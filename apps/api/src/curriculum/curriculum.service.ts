import { academicYears, and, asc, classSubjects, classes, eq, inArray, sections, staff, subjects, syllabusProgress, syllabusUnits, teacherAssignments, type Tx, users } from '@erp/db';
import { AppError, type SetSyllabusInput, type SyllabusProgressInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { TeachingScope } from '../academics/teaching-scope.js';
import { loadInstitute, localDate } from '../common/institute.js';
import { currentContext, currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';

const unitColumns = { id: syllabusUnits.id, classId: syllabusUnits.classId, subjectId: syllabusUnits.subjectId, seq: syllabusUnits.seq, name: syllabusUnits.name, topics: syllabusUnits.topics, plannedPeriods: syllabusUnits.plannedPeriods, targetDate: syllabusUnits.targetDate };
const progressColumns = { unitId: syllabusProgress.unitId, sectionId: syllabusProgress.sectionId, status: syllabusProgress.status, startedOn: syllabusProgress.startedOn, completedOn: syllabusProgress.completedOn, note: syllabusProgress.note };

/** Syllabus plans per class subject and each section's progress through them (M10). */
@Injectable()
export class CurriculumService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly scope: TeachingScope,
    private readonly audit: AuditService,
  ) {}

  /** The plan for one class subject with every section's status per unit. */
  plan(classId: string, subjectId: string) {
    return this.tenantDb.run(async (tx) => {
      const year = await this.currentYear(tx);
      const [cls] = await tx.select({ id: classes.id, name: classes.name }).from(classes).where(eq(classes.id, classId));
      const [subject] = await tx.select({ id: subjects.id, name: subjects.name }).from(subjects).where(eq(subjects.id, subjectId));
      if (!cls || !subject) throw new AppError('not_found', 'Class or subject not found');
      const units = await tx.select(unitColumns).from(syllabusUnits).where(and(eq(syllabusUnits.academicYearId, year.id), eq(syllabusUnits.classId, classId), eq(syllabusUnits.subjectId, subjectId))).orderBy(asc(syllabusUnits.seq));
      const sectionRows = await tx.select({ id: sections.id, name: sections.name }).from(sections).where(and(eq(sections.classId, classId), eq(sections.academicYearId, year.id))).orderBy(asc(sections.name));
      const progress = units.length ? await tx.select(progressColumns).from(syllabusProgress).where(inArray(syllabusProgress.unitId, units.map((u) => u.id))) : [];
      return {
        class: cls,
        subject,
        sections: sectionRows,
        units: units.map((u) => ({ ...u, sections: sectionRows.map((s) => ({ sectionId: s.id, sectionName: s.name, ...(progress.find((p) => p.unitId === u.id && p.sectionId === s.id) ?? { status: 'not_started' as const, startedOn: null, completedOn: null, note: null }) })) })),
      };
    });
  }

  /** Replaces the plan. Teachers of the subject (curriculum.manage) or the office (academics.manage). */
  setPlan(classId: string, subjectId: string, input: SetSyllabusInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const perms = currentContext().permissions;
      if (!perms.has('academics.manage')) {
        if (!perms.has('curriculum.manage') || !(await this.scope.teachesInClass(tx, classId, subjectId))) throw new AppError('forbidden', 'Only teachers of this subject or the office can edit the syllabus');
      }
      const year = await this.currentYear(tx);
      const [taught] = await tx.select({ id: classSubjects.id }).from(classSubjects).where(and(eq(classSubjects.classId, classId), eq(classSubjects.subjectId, subjectId)));
      if (!taught) throw new AppError('invalid', 'That subject is not taught in this class');
      const existing = await tx.select({ id: syllabusUnits.id }).from(syllabusUnits).where(and(eq(syllabusUnits.academicYearId, year.id), eq(syllabusUnits.classId, classId), eq(syllabusUnits.subjectId, subjectId)));
      const keep: string[] = [];
      for (const [i, u] of input.units.entries()) {
        const seq = i + 1;
        if (u.id && existing.some((e) => e.id === u.id)) {
          await tx.update(syllabusUnits).set({ seq, name: u.name, topics: u.topics, plannedPeriods: u.plannedPeriods, targetDate: u.targetDate }).where(eq(syllabusUnits.id, u.id));
          keep.push(u.id);
        } else {
          const [row] = await tx.insert(syllabusUnits).values({ instituteId, academicYearId: year.id, classId, subjectId, seq, name: u.name, topics: u.topics, plannedPeriods: u.plannedPeriods, targetDate: u.targetDate }).returning({ id: syllabusUnits.id });
          keep.push(row!.id);
        }
      }
      const gone = existing.filter((e) => !keep.includes(e.id)).map((e) => e.id);
      if (gone.length) await tx.delete(syllabusUnits).where(inArray(syllabusUnits.id, gone));
      await this.audit.record(tx, { action: 'curriculum.set', entity: 'class', entityId: classId, after: { subjectId, units: input.units.length } });
      return { units: keep.length };
    });
  }

  /** Every subject of a section with its units, progress and coverage. */
  section(sectionId: string) {
    return this.tenantDb.run((tx) => this.sectionIn(tx, sectionId));
  }

  async sectionIn(tx: Tx, sectionId: string) {
    const [section] = await tx.select({ id: sections.id, name: sections.name, classId: sections.classId, className: classes.name, academicYearId: sections.academicYearId }).from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(eq(sections.id, sectionId));
    if (!section) throw new AppError('not_found', 'Section not found');
    const today = localDate((await loadInstitute(tx)).timezone);
    const subjectRows = await tx.select({ id: subjects.id, name: subjects.name }).from(classSubjects).innerJoin(subjects, eq(subjects.id, classSubjects.subjectId)).where(eq(classSubjects.classId, section.classId)).orderBy(asc(subjects.name));
    const units = await tx.select(unitColumns).from(syllabusUnits).where(and(eq(syllabusUnits.academicYearId, section.academicYearId), eq(syllabusUnits.classId, section.classId))).orderBy(asc(syllabusUnits.seq));
    const progress = await tx.select(progressColumns).from(syllabusProgress).where(eq(syllabusProgress.sectionId, sectionId));
    const teachers = await tx
      .select({ subjectId: teacherAssignments.subjectId, name: users.name })
      .from(teacherAssignments)
      .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .where(eq(teacherAssignments.sectionId, sectionId));
    return {
      section: { id: section.id, name: section.name, classId: section.classId, className: section.className },
      subjects: subjectRows.map((s) => {
        const mine = units.filter((u) => u.subjectId === s.id).map((u) => ({ ...u, ...(progress.find((p) => p.unitId === u.id) ?? { status: 'not_started' as const, startedOn: null, completedOn: null, note: null }) }));
        return { ...s, teachers: teachers.filter((t) => t.subjectId === s.id).map((t) => t.name), units: mine, coverage: coverage(mine, today) };
      }),
    };
  }

  /** A teacher marks a unit as being taught or finished in one section. */
  setProgress(sectionId: string, unitId: string, input: SyllabusProgressInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const [unit] = await tx.select(unitColumns).from(syllabusUnits).where(eq(syllabusUnits.id, unitId));
      const [section] = await tx.select({ classId: sections.classId }).from(sections).where(eq(sections.id, sectionId));
      if (!unit || !section || section.classId !== unit.classId) throw new AppError('not_found', 'Unit not found for this section');
      if (!currentContext().permissions.has('academics.manage') && !(await this.scope.teachesSubjectOrClass(tx, sectionId, unit.subjectId))) throw new AppError('forbidden', 'You do not teach this subject in this section');
      const today = localDate((await loadInstitute(tx)).timezone);
      const me = await this.scope.staffId(tx);
      const [before] = await tx.select(progressColumns).from(syllabusProgress).where(and(eq(syllabusProgress.unitId, unitId), eq(syllabusProgress.sectionId, sectionId)));
      const startedOn = input.status === 'not_started' ? null : (before?.startedOn ?? today);
      const completedOn = input.status === 'completed' ? (before?.completedOn ?? today) : null;
      await tx
        .insert(syllabusProgress)
        .values({ instituteId, unitId, sectionId, status: input.status, startedOn, completedOn, note: input.note, updatedBy: me })
        .onConflictDoUpdate({ target: [syllabusProgress.unitId, syllabusProgress.sectionId], set: { status: input.status, startedOn, completedOn, note: input.note, updatedBy: me, updatedAt: new Date() } });
      await this.audit.record(tx, { action: 'curriculum.progress', entity: 'section', entityId: sectionId, before: before ?? null, after: { unitId, ...input } });
      return this.sectionIn(tx, sectionId);
    });
  }

  /** Office overview: coverage per section and subject, with units behind their target date. */
  overview() {
    return this.tenantDb.run(async (tx) => {
      const year = await this.currentYear(tx);
      const today = localDate((await loadInstitute(tx)).timezone);
      const sectionRows = await tx.select({ id: sections.id, name: sections.name, classId: sections.classId, className: classes.name, level: classes.level }).from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(eq(sections.academicYearId, year.id)).orderBy(asc(classes.level), asc(sections.name));
      const subjectRows = await tx.select({ classId: classSubjects.classId, id: subjects.id, name: subjects.name }).from(classSubjects).innerJoin(subjects, eq(subjects.id, classSubjects.subjectId)).orderBy(asc(subjects.name));
      const units = await tx.select(unitColumns).from(syllabusUnits).where(eq(syllabusUnits.academicYearId, year.id));
      const progress = units.length ? await tx.select(progressColumns).from(syllabusProgress).where(inArray(syllabusProgress.unitId, units.map((u) => u.id))) : [];
      const rows = sectionRows.flatMap((s) =>
        subjectRows
          .filter((sub) => sub.classId === s.classId)
          .map((sub) => {
            const mine = units.filter((u) => u.classId === s.classId && u.subjectId === sub.id).map((u) => ({ ...u, ...(progress.find((p) => p.unitId === u.id && p.sectionId === s.id) ?? { status: 'not_started' as const, completedOn: null }) }));
            return { sectionId: s.id, sectionName: s.name, classId: s.classId, className: s.className, subjectId: sub.id, subjectName: sub.name, ...coverage(mine, today) };
          }),
      );
      const planned = rows.filter((r) => r.total > 0);
      return {
        date: today,
        totals: {
          combinations: rows.length,
          planned: planned.length,
          averagePercent: planned.length ? Math.round(planned.reduce((n, r) => n + (r.percent ?? 0), 0) / planned.length) : null,
          behind: planned.filter((r) => r.behind > 0).length,
        },
        rows,
      };
    });
  }

  /** Read-only view for a family: what the child's section has covered. */
  async forChild(tx: Tx, sectionId: string | null) {
    if (!sectionId) return { subjects: [] };
    const data = await this.sectionIn(tx, sectionId);
    return { subjects: data.subjects.map((s) => ({ id: s.id, name: s.name, coverage: s.coverage, units: s.units.map((u) => ({ id: u.id, name: u.name, topics: u.topics, status: u.status, completedOn: u.completedOn })) })) };
  }

  private async currentYear(tx: Tx) {
    const [year] = await tx.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true));
    if (!year) throw new AppError('invalid', 'No current academic year');
    return year;
  }
}

/** Completed share and how many units passed their target date without being completed. */
export function coverage(units: { status: string; targetDate: string | null }[], today: string) {
  const total = units.length;
  const completed = units.filter((u) => u.status === 'completed').length;
  const inProgress = units.filter((u) => u.status === 'in_progress').length;
  const behind = units.filter((u) => u.status !== 'completed' && u.targetDate && u.targetDate < today).length;
  return { total, completed, inProgress, behind, percent: total ? Math.round((completed / total) * 100) : null };
}
