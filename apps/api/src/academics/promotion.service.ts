import { academicYears, and, asc, classes, eq, enrollments, inArray, sections, sql, students, type Tx } from '@erp/db';
import { AppError, type PromoteInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';

interface SectionRow {
  id: string;
  name: string;
  classId: string;
  className: string;
  level: number;
}

/**
 * Year-end promotion (ACA-05): every active student of the current year moves to the next class
 * in the target year, into a section of the same name (created when missing). Detained students
 * repeat their class; students of the highest class graduate and become alumni.
 */
@Injectable()
export class PromotionService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  plan(targetYearId: string) {
    return this.tenantDb.run(async (tx) => {
      const { current, target } = await this.years(tx, targetYearId);
      const classRows = await tx.select({ id: classes.id, name: classes.name, level: classes.level }).from(classes).orderBy(asc(classes.level), asc(classes.name));
      const from = await this.sectionsOf(tx, current.id);
      const to = await this.sectionsOf(tx, target.id);
      const counts = from.length
        ? await tx.select({ sectionId: enrollments.sectionId, n: sql<number>`count(*)`.mapWith(Number) }).from(enrollments).innerJoin(students, eq(students.id, enrollments.studentId)).where(and(inArray(enrollments.sectionId, from.map((s) => s.id)), eq(enrollments.status, 'active'), eq(students.status, 'active'))).groupBy(enrollments.sectionId)
        : [];
      const already = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(enrollments).where(eq(enrollments.academicYearId, target.id));
      return {
        from: { id: current.id, name: current.name },
        to: { id: target.id, name: target.name, enrolled: already[0]?.n ?? 0 },
        sections: from.map((s) => {
          const next = classRows.find((c) => c.level === s.level + 1) ?? null;
          const targetSection = next ? (to.find((t) => t.classId === next.id && t.name === s.name) ?? null) : null;
          return {
            sectionId: s.id,
            className: s.className,
            sectionName: s.name,
            students: counts.find((c) => c.sectionId === s.id)?.n ?? 0,
            graduates: next === null,
            target: next ? { classId: next.id, className: next.name, sectionName: s.name, exists: Boolean(targetSection) } : null,
          };
        }),
      };
    });
  }

  promote(targetYearId: string, input: PromoteInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const { current, target } = await this.years(tx, targetYearId);
      const classRows = await tx.select({ id: classes.id, name: classes.name, level: classes.level }).from(classes).orderBy(asc(classes.level), asc(classes.name));
      const from = await this.sectionsOf(tx, current.id);
      const to = await this.sectionsOf(tx, target.id);
      const detained = new Set(input.detainedStudentIds);
      const rows = from.length
        ? await tx
            .select({ id: enrollments.id, studentId: enrollments.studentId, sectionId: enrollments.sectionId, rollNo: enrollments.rollNo })
            .from(enrollments)
            .innerJoin(students, eq(students.id, enrollments.studentId))
            .where(and(inArray(enrollments.sectionId, from.map((s) => s.id)), eq(enrollments.status, 'active'), eq(students.status, 'active')))
        : [];
      const existing = new Set((await tx.select({ studentId: enrollments.studentId }).from(enrollments).where(eq(enrollments.academicYearId, target.id))).map((r) => r.studentId));
      const stats = { promoted: 0, detained: 0, graduated: 0, skipped: 0, sectionsCreated: 0 };

      const ensureSection = async (classId: string, name: string) => {
        const found = to.find((t) => t.classId === classId && t.name === name);
        if (found) return found;
        const [row] = await tx.insert(sections).values({ instituteId, classId, academicYearId: target.id, name }).returning({ id: sections.id });
        const cls = classRows.find((c) => c.id === classId)!;
        const made = { id: row!.id, name, classId, className: cls.name, level: cls.level };
        to.push(made);
        stats.sectionsCreated += 1;
        return made;
      };

      for (const e of rows) {
        if (existing.has(e.studentId)) {
          stats.skipped += 1;
          continue;
        }
        const section = from.find((s) => s.id === e.sectionId)!;
        const repeat = detained.has(e.studentId);
        const nextClass = repeat ? classRows.find((c) => c.id === section.classId)! : (classRows.find((c) => c.level === section.level + 1) ?? null);
        if (!nextClass) {
          await tx.update(enrollments).set({ status: 'promoted' }).where(eq(enrollments.id, e.id));
          await tx.update(students).set({ status: 'alumni' }).where(eq(students.id, e.studentId));
          stats.graduated += 1;
          continue;
        }
        const targetSection = await ensureSection(nextClass.id, section.name);
        // Roll numbers are kept where free; clashes are left blank for the office to renumber.
        const [taken] = await tx.select({ id: enrollments.id }).from(enrollments).where(and(eq(enrollments.sectionId, targetSection.id), e.rollNo === null ? sql`false` : eq(enrollments.rollNo, e.rollNo))).limit(1);
        await tx.insert(enrollments).values({ instituteId, studentId: e.studentId, sectionId: targetSection.id, academicYearId: target.id, rollNo: taken ? null : e.rollNo, status: 'active' });
        await tx.update(enrollments).set({ status: repeat ? 'detained' : 'promoted' }).where(eq(enrollments.id, e.id));
        existing.add(e.studentId);
        if (repeat) stats.detained += 1;
        else stats.promoted += 1;
      }
      await this.audit.record(tx, { action: 'academic_year.promote', entity: 'academic_year', entityId: target.id, after: { from: current.id, ...stats, detainedStudentIds: input.detainedStudentIds } });
      return stats;
    });
  }

  private async years(tx: Tx, targetYearId: string) {
    const [current] = await tx.select({ id: academicYears.id, name: academicYears.name, endDate: academicYears.endDate }).from(academicYears).where(eq(academicYears.isCurrent, true));
    if (!current) throw new AppError('invalid', 'No current academic year');
    const [target] = await tx.select({ id: academicYears.id, name: academicYears.name, startDate: academicYears.startDate }).from(academicYears).where(eq(academicYears.id, targetYearId));
    if (!target) throw new AppError('not_found', 'Academic year not found');
    if (target.id === current.id) throw new AppError('invalid', 'Choose the year students move into, not the current one');
    if (target.startDate < current.endDate) throw new AppError('invalid', 'The target year must start after the current year ends');
    return { current, target };
  }

  private sectionsOf(tx: Tx, yearId: string): Promise<SectionRow[]> {
    return tx
      .select({ id: sections.id, name: sections.name, classId: sections.classId, className: classes.name, level: classes.level })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(eq(sections.academicYearId, yearId))
      .orderBy(asc(classes.level), asc(sections.name));
  }
}
