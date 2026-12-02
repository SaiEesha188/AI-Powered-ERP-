import { academicYears, and, asc, classes, counters, enrollments, eq, feeHeads, feeStructureItems, feeStructures, inArray, invoices, sections, sql, studentFees, students, type Tx } from '@erp/db';
import { AppError, type AssignFeesInput, type ConcessionInput, type FeeHeadsInput, type FeeStructureInput, type UpdateFeeStructureInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';

const DEFAULT_HEADS = [
  { name: 'Tuition fee', frequency: 'term' as const, seq: 1 },
  { name: 'Annual charges', frequency: 'annual' as const, seq: 2 },
  { name: 'Examination fee', frequency: 'term' as const, seq: 3 },
  { name: 'Transport', frequency: 'monthly' as const, seq: 4 },
];

export const num = (v: string | number | null | undefined) => (v === null || v === undefined ? 0 : Math.round(Number(v) * 100) / 100);
const pad = (n: number) => String(n).padStart(5, '0');

/** Fee heads, class structures, who pays what, and the invoices that follow (M16). */
@Injectable()
export class FeesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
  ) {}

  // --- numbering ---

  /** Next number in a per-institute series; the row lock serialises concurrent callers. */
  async nextNumber(tx: Tx, series: 'invoice' | 'receipt', instituteId: string = currentTenant().instituteId) {
    const [row] = await tx
      .insert(counters)
      .values({ instituteId, key: series, value: 1 })
      .onConflictDoUpdate({ target: [counters.instituteId, counters.key], set: { value: sql`${counters.value} + 1` } })
      .returning({ value: counters.value });
    return `${series === 'invoice' ? 'INV' : 'RCP'}-${pad(row!.value)}`;
  }

  // --- heads ---

  heads() {
    return this.tenantDb.run((tx) => this.ensureHeads(tx));
  }

  async ensureHeads(tx: Tx) {
    const load = () => tx.select({ id: feeHeads.id, name: feeHeads.name, frequency: feeHeads.frequency, seq: feeHeads.seq }).from(feeHeads).orderBy(asc(feeHeads.seq), asc(feeHeads.name));
    const rows = await load();
    if (rows.length) return rows;
    await tx.insert(feeHeads).values(DEFAULT_HEADS.map((h) => ({ instituteId: currentTenant().instituteId, ...h })));
    return load();
  }

  setHeads(input: FeeHeadsInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const existing = await this.ensureHeads(tx);
      const keep: string[] = [];
      for (const [i, h] of input.heads.entries()) {
        if (h.id && existing.some((e) => e.id === h.id)) {
          await tx.update(feeHeads).set({ name: h.name, frequency: h.frequency, seq: i }).where(eq(feeHeads.id, h.id));
          keep.push(h.id);
        } else {
          const [row] = await tx.insert(feeHeads).values({ instituteId, name: h.name, frequency: h.frequency, seq: i }).returning({ id: feeHeads.id });
          keep.push(row!.id);
        }
      }
      for (const e of existing.filter((x) => !keep.includes(x.id))) {
        const [used] = await tx.select({ id: feeStructureItems.id }).from(feeStructureItems).where(eq(feeStructureItems.headId, e.id)).limit(1);
        if (used) throw new AppError('conflict', `${e.name} is used in a fee structure and cannot be removed`);
        await tx.delete(feeHeads).where(eq(feeHeads.id, e.id));
      }
      await this.audit.record(tx, { action: 'fees.heads', entity: 'institute', entityId: instituteId, before: existing, after: input.heads });
      return this.ensureHeads(tx);
    });
  }

  // --- structures ---

  structures() {
    return this.tenantDb.run(async (tx) => {
      const year = await this.currentYear(tx);
      const rows = await tx
        .select({ id: feeStructures.id, classId: feeStructures.classId, className: classes.name, classLevel: classes.level, name: feeStructures.name })
        .from(feeStructures)
        .innerJoin(classes, eq(classes.id, feeStructures.classId))
        .where(eq(feeStructures.academicYearId, year.id))
        .orderBy(asc(classes.level));
      const items = rows.length ? await this.itemsFor(tx, rows.map((r) => r.id)) : [];
      const assigned = rows.length
        ? await tx.select({ structureId: studentFees.structureId, n: sql<number>`count(*)`.mapWith(Number) }).from(studentFees).where(inArray(studentFees.structureId, rows.map((r) => r.id))).groupBy(studentFees.structureId)
        : [];
      return rows.map((r) => {
        const mine = items.filter((i) => i.structureId === r.id);
        return { ...r, items: mine, total: mine.reduce((n, i) => n + i.amount, 0), students: assigned.find((a) => a.structureId === r.id)?.n ?? 0 };
      });
    });
  }

  private async itemsFor(tx: Tx, structureIds: string[]) {
    const rows = await tx
      .select({ id: feeStructureItems.id, structureId: feeStructureItems.structureId, headId: feeStructureItems.headId, headName: feeHeads.name, label: feeStructureItems.label, amount: feeStructureItems.amount, dueDate: feeStructureItems.dueDate, seq: feeStructureItems.seq })
      .from(feeStructureItems)
      .innerJoin(feeHeads, eq(feeHeads.id, feeStructureItems.headId))
      .where(inArray(feeStructureItems.structureId, structureIds))
      .orderBy(asc(feeStructureItems.dueDate), asc(feeStructureItems.seq));
    return rows.map((r) => ({ ...r, amount: num(r.amount) }));
  }

  createStructure(input: FeeStructureInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const year = await this.currentYear(tx);
      const [cls] = await tx.select({ id: classes.id }).from(classes).where(eq(classes.id, input.classId));
      if (!cls) throw new AppError('not_found', 'Class not found');
      const [dup] = await tx.select({ id: feeStructures.id }).from(feeStructures).where(and(eq(feeStructures.academicYearId, year.id), eq(feeStructures.classId, input.classId)));
      if (dup) throw new AppError('conflict', 'This class already has a fee structure for the year');
      await this.assertHeads(tx, input.items.map((i) => i.headId));
      const [row] = await tx.insert(feeStructures).values({ instituteId, academicYearId: year.id, classId: input.classId, name: input.name }).returning({ id: feeStructures.id });
      await tx.insert(feeStructureItems).values(input.items.map((i, seq) => ({ instituteId, structureId: row!.id, headId: i.headId, label: i.label, amount: String(i.amount), dueDate: i.dueDate, seq })));
      await this.audit.record(tx, { action: 'fees.structure.create', entity: 'fee_structure', entityId: row!.id, after: input });
      return this.structureIn(tx, row!.id);
    });
  }

  /** Edits lines. Lines already billed keep their invoices; removed lines must be unbilled. */
  updateStructure(id: string, input: UpdateFeeStructureInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const before = await this.structureIn(tx, id);
      await this.assertHeads(tx, input.items.map((i) => i.headId));
      await tx.update(feeStructures).set({ name: input.name }).where(eq(feeStructures.id, id));
      const keep: string[] = [];
      for (const [seq, i] of input.items.entries()) {
        if (i.id && before.items.some((b) => b.id === i.id)) {
          await tx.update(feeStructureItems).set({ headId: i.headId, label: i.label, amount: String(i.amount), dueDate: i.dueDate, seq }).where(eq(feeStructureItems.id, i.id));
          keep.push(i.id);
        } else {
          const [row] = await tx.insert(feeStructureItems).values({ instituteId, structureId: id, headId: i.headId, label: i.label, amount: String(i.amount), dueDate: i.dueDate, seq }).returning({ id: feeStructureItems.id });
          keep.push(row!.id);
        }
      }
      for (const gone of before.items.filter((b) => !keep.includes(b.id))) {
        const [billed] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.structureItemId, gone.id)).limit(1);
        if (billed) throw new AppError('conflict', `"${gone.headName} · ${gone.label}" has invoices already; cancel them before removing it`);
        await tx.delete(feeStructureItems).where(eq(feeStructureItems.id, gone.id));
      }
      await this.audit.record(tx, { action: 'fees.structure.update', entity: 'fee_structure', entityId: id, before, after: input });
      return this.structureIn(tx, id);
    });
  }

  deleteStructure(id: string) {
    return this.tenantDb.run(async (tx) => {
      const before = await this.structureIn(tx, id);
      const [assigned] = await tx.select({ id: studentFees.id }).from(studentFees).where(eq(studentFees.structureId, id)).limit(1);
      if (assigned) throw new AppError('conflict', 'Students are assigned to this structure');
      await tx.delete(feeStructures).where(eq(feeStructures.id, id));
      await this.audit.record(tx, { action: 'fees.structure.delete', entity: 'fee_structure', entityId: id, before });
    });
  }

  async structureIn(tx: Tx, id: string) {
    const [row] = await tx.select({ id: feeStructures.id, classId: feeStructures.classId, className: classes.name, name: feeStructures.name, academicYearId: feeStructures.academicYearId }).from(feeStructures).innerJoin(classes, eq(classes.id, feeStructures.classId)).where(eq(feeStructures.id, id));
    if (!row) throw new AppError('not_found', 'Fee structure not found');
    const items = await this.itemsFor(tx, [id]);
    return { ...row, items, total: items.reduce((n, i) => n + i.amount, 0) };
  }

  // --- assignment and billing ---

  /**
   * Assigns the structure to students of its class (all active enrolments this year unless ids
   * are given) and raises one invoice per instalment line. Safe to run again: nothing is
   * billed twice.
   */
  assign(structureId: string, input: AssignFeesInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const structure = await this.structureIn(tx, structureId);
      const enrolled = await tx
        .select({ studentId: enrollments.studentId })
        .from(enrollments)
        .innerJoin(sections, eq(sections.id, enrollments.sectionId))
        .innerJoin(students, eq(students.id, enrollments.studentId))
        .where(and(eq(enrollments.academicYearId, structure.academicYearId), eq(enrollments.status, 'active'), eq(students.status, 'active'), eq(sections.classId, structure.classId), input.studentIds ? inArray(enrollments.studentId, input.studentIds) : undefined));
      let assigned = 0;
      let raised = 0;
      for (const { studentId } of enrolled) {
        const [plan] = await tx
          .insert(studentFees)
          .values({ instituteId, studentId, academicYearId: structure.academicYearId, structureId })
          .onConflictDoNothing({ target: [studentFees.studentId, studentFees.academicYearId] })
          .returning({ id: studentFees.id });
        if (plan) assigned += 1;
        raised += await this.raiseInvoices(tx, studentId, structure);
      }
      await this.audit.record(tx, { action: 'fees.assign', entity: 'fee_structure', entityId: structureId, after: { students: enrolled.length, assigned, invoices: raised } });
      return { students: enrolled.length, assigned, invoices: raised };
    });
  }

  /** Invoices for every line of the student's plan that is not billed yet. */
  async raiseInvoices(tx: Tx, studentId: string, structure: Awaited<ReturnType<FeesService['structureIn']>>) {
    const { instituteId } = currentTenant();
    const [plan] = await tx.select({ structureId: studentFees.structureId, concessionPercent: studentFees.concessionPercent }).from(studentFees).where(and(eq(studentFees.studentId, studentId), eq(studentFees.academicYearId, structure.academicYearId)));
    if (!plan || plan.structureId !== structure.id) return 0;
    const pct = num(plan.concessionPercent);
    const billed = (await tx.select({ itemId: invoices.structureItemId }).from(invoices).where(and(eq(invoices.studentId, studentId), inArray(invoices.structureItemId, structure.items.map((i) => i.id))))).map((r) => r.itemId);
    let raised = 0;
    for (const item of structure.items.filter((i) => !billed.includes(i.id))) {
      const concession = Math.round(item.amount * pct) / 100;
      const net = Math.round((item.amount - concession) * 100) / 100;
      await tx.insert(invoices).values({
        instituteId,
        number: await this.nextNumber(tx, 'invoice'),
        studentId,
        academicYearId: structure.academicYearId,
        structureItemId: item.id,
        title: `${item.headName} · ${item.label}`,
        lines: [{ headName: item.headName, label: item.label, amount: item.amount, concession, net }],
        gross: String(item.amount),
        concession: String(concession),
        total: String(net),
        dueDate: item.dueDate,
        status: net === 0 ? 'paid' : 'open',
      });
      raised += 1;
    }
    return raised;
  }

  /** A percentage off every line; recalculates open invoices nothing has been paid against. */
  setConcession(studentId: string, input: ConcessionInput) {
    return this.tenantDb.run(async (tx) => {
      const year = await this.currentYear(tx);
      const [plan] = await tx.select({ id: studentFees.id, concessionPercent: studentFees.concessionPercent }).from(studentFees).where(and(eq(studentFees.studentId, studentId), eq(studentFees.academicYearId, year.id)));
      if (!plan) throw new AppError('not_found', 'This student has no fee plan for the year');
      await tx.update(studentFees).set({ concessionPercent: String(input.concessionPercent), concessionNote: input.concessionNote }).where(eq(studentFees.id, plan.id));
      const open = await tx.select({ id: invoices.id, lines: invoices.lines, paid: invoices.paid }).from(invoices).where(and(eq(invoices.studentId, studentId), eq(invoices.academicYearId, year.id), eq(invoices.status, 'open')));
      let recalculated = 0;
      for (const inv of open) {
        if (num(inv.paid) > 0) continue;
        const lines = inv.lines.map((l) => {
          const concession = Math.round(l.amount * input.concessionPercent) / 100;
          return { ...l, concession, net: Math.round((l.amount - concession) * 100) / 100 };
        });
        const total = lines.reduce((n, l) => n + l.net, 0);
        await tx.update(invoices).set({ lines, concession: String(lines.reduce((n, l) => n + l.concession, 0)), total: String(total), status: total === 0 ? 'paid' : 'open' }).where(eq(invoices.id, inv.id));
        recalculated += 1;
      }
      await this.audit.record(tx, { action: 'fees.concession', entity: 'student', entityId: studentId, before: { concessionPercent: num(plan.concessionPercent) }, after: { ...input, recalculated } });
      return { recalculated };
    });
  }

  private async assertHeads(tx: Tx, headIds: string[]) {
    const ids = [...new Set(headIds)];
    const rows = await tx.select({ id: feeHeads.id }).from(feeHeads).where(inArray(feeHeads.id, ids));
    if (rows.length !== ids.length) throw new AppError('invalid', 'Unknown fee head');
  }

  async currentYear(tx: Tx) {
    const [year] = await tx.select({ id: academicYears.id, name: academicYears.name }).from(academicYears).where(eq(academicYears.isCurrent, true));
    if (!year) throw new AppError('invalid', 'No current academic year');
    return year;
  }
}
