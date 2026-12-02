import { academicYears, and, asc, classes, desc, enrollments, eq, gt, guardians, inArray, institutes, invoices, lt, notificationEvents, or, payments, sections, sql, studentGuardians, students, type Tx, users } from '@erp/db';
import { AppError, type FeeRemindersInput, type ListInvoicesQuery, type RecordPaymentInput } from '@erp/shared';
import { Inject, Injectable } from '@nestjs/common';
import { loadInstitute, localDate } from '../common/institute.js';
import { currentTenant } from '../common/request-context.js';
import { CONFIG, type Config } from '../config.js';
import { AuditService, TenantDb } from '../core/core.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { FeesService, num } from './fees.service.js';

const invoiceColumns = {
  id: invoices.id,
  number: invoices.number,
  studentId: invoices.studentId,
  studentName: students.name,
  admissionNo: students.admissionNo,
  title: invoices.title,
  dueDate: invoices.dueDate,
  gross: invoices.gross,
  concession: invoices.concession,
  total: invoices.total,
  paid: invoices.paid,
  status: invoices.status,
  createdAt: invoices.createdAt,
};

/** Invoices, counter payments with receipts, dues and reminders (M16). */
@Injectable()
export class BillingService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly tenantDb: TenantDb,
    private readonly fees: FeesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  list(query: ListInvoicesQuery) {
    return this.tenantDb.run(async (tx) => {
      const institute = await loadInstitute(tx);
      const today = localDate(institute.timezone);
      const year = await this.fees.currentYear(tx);
      const q = query.q ? `%${query.q}%` : null;
      const rows = await tx
        .select({ ...invoiceColumns, sectionId: sections.id, sectionName: sections.name, className: classes.name })
        .from(invoices)
        .innerJoin(students, eq(students.id, invoices.studentId))
        .leftJoin(enrollments, and(eq(enrollments.studentId, invoices.studentId), eq(enrollments.academicYearId, year.id), eq(enrollments.status, 'active')))
        .leftJoin(sections, eq(sections.id, enrollments.sectionId))
        .leftJoin(classes, eq(classes.id, sections.classId))
        .where(
          and(
            eq(invoices.academicYearId, year.id),
            query.status === 'overdue' ? and(eq(invoices.status, 'open'), lt(invoices.dueDate, today)) : query.status ? eq(invoices.status, query.status) : undefined,
            query.sectionId ? eq(sections.id, query.sectionId) : undefined,
            query.studentId ? eq(invoices.studentId, query.studentId) : undefined,
            q ? or(sql`${students.name} ilike ${q}`, sql`${students.admissionNo} ilike ${q}`, sql`${invoices.number} ilike ${q}`) : undefined,
          ),
        )
        .orderBy(asc(invoices.dueDate), asc(students.name))
        .limit(500);
      return rows.map((r) => this.shape(r, today));
    });
  }

  private shape<T extends { total: string; paid: string; gross: string; concession: string; status: string; dueDate: string }>(r: T, today: string) {
    const total = num(r.total);
    const paid = num(r.paid);
    return { ...r, gross: num(r.gross), concession: num(r.concession), total, paid, balance: Math.round((total - paid) * 100) / 100, overdue: r.status === 'open' && r.dueDate < today };
  }

  get(id: string) {
    return this.tenantDb.run((tx) => this.detail(tx, id));
  }

  async detail(tx: Tx, id: string) {
    const institute = await loadInstitute(tx);
    const today = localDate(institute.timezone);
    const [row] = await tx.select({ ...invoiceColumns, lines: invoices.lines }).from(invoices).innerJoin(students, eq(students.id, invoices.studentId)).where(eq(invoices.id, id));
    if (!row) throw new AppError('not_found', 'Invoice not found');
    const paid = await tx
      .select({ id: payments.id, receiptNo: payments.receiptNo, amount: payments.amount, method: payments.method, reference: payments.reference, paidOn: payments.paidOn, note: payments.note, receivedBy: users.name })
      .from(payments)
      .leftJoin(users, eq(users.id, payments.receivedBy))
      .where(eq(payments.invoiceId, id))
      .orderBy(desc(payments.paidOn), desc(payments.createdAt));
    return { ...this.shape(row, today), payments: paid.map((p) => ({ ...p, amount: num(p.amount) })) };
  }

  /** Counter payment: part or full. Issues a receipt number and tells the family. */
  recordPayment(invoiceId: string, input: RecordPaymentInput) {
    return this.tenantDb.run(async (tx) => {
      await this.recordPaymentIn(tx, invoiceId, input, currentTenant());
      return this.detail(tx, invoiceId);
    });
  }

  /** The payment itself; `actor.userId` is null when a gateway webhook settles it. */
  async recordPaymentIn(tx: Tx, invoiceId: string, input: RecordPaymentInput, actor: { instituteId: string; userId: string | null }) {
    const institute = await loadInstitute(tx, actor.instituteId);
    const inv = await this.detail(tx, invoiceId);
    if (inv.status !== 'open') throw new AppError('conflict', `This invoice is ${inv.status}`);
    if (input.amount > inv.balance + 0.005) throw new AppError('invalid', `Amount exceeds the balance of Rs ${inv.balance}`);
    const paidOn = input.paidOn ?? localDate(institute.timezone);
    const receiptNo = await this.fees.nextNumber(tx, 'receipt', actor.instituteId);
    const [row] = await tx
      .insert(payments)
      .values({ instituteId: actor.instituteId, invoiceId, studentId: inv.studentId, receiptNo, amount: String(input.amount), method: input.method, reference: input.reference, paidOn, note: input.note, receivedBy: actor.userId })
      .returning({ id: payments.id });
    const paid = Math.round((inv.paid + input.amount) * 100) / 100;
    await tx.update(invoices).set({ paid: String(paid), status: paid >= inv.total ? 'paid' : 'open' }).where(eq(invoices.id, invoiceId));
    await this.audit.record(tx, { action: 'fees.payment', entity: 'invoice', entityId: invoiceId, after: { ...input, receiptNo, paymentId: row!.id }, instituteId: actor.instituteId, actorId: actor.userId });
    await tx.insert(notificationEvents).values({ instituteId: actor.instituteId, actorId: actor.userId, type: 'fee.receipt', payload: { paymentId: row!.id } });
    return { paymentId: row!.id, receiptNo };
  }

  cancel(invoiceId: string) {
    return this.tenantDb.run(async (tx) => {
      const inv = await this.detail(tx, invoiceId);
      if (inv.status === 'cancelled') return inv;
      if (inv.paid > 0) throw new AppError('conflict', 'Payments were recorded against this invoice');
      await tx.update(invoices).set({ status: 'cancelled' }).where(eq(invoices.id, invoiceId));
      await this.audit.record(tx, { action: 'fees.invoice.cancel', entity: 'invoice', entityId: invoiceId, before: { status: inv.status } });
      return this.detail(tx, invoiceId);
    });
  }

  /** The office dashboard: billed, collected, outstanding, overdue, monthly collection, per class dues. */
  summary() {
    return this.tenantDb.run(async (tx) => {
      const institute = await loadInstitute(tx);
      const today = localDate(institute.timezone);
      const year = await this.fees.currentYear(tx);
      const [totals] = await tx
        .select({
          billed: sql<number>`coalesce(sum(${invoices.total}), 0)`.mapWith(Number),
          collected: sql<number>`coalesce(sum(${invoices.paid}), 0)`.mapWith(Number),
          invoices: sql<number>`count(*)`.mapWith(Number),
          overdueAmount: sql<number>`coalesce(sum(case when ${invoices.status} = 'open' and ${invoices.dueDate} < ${today} then ${invoices.total} - ${invoices.paid} else 0 end), 0)`.mapWith(Number),
          overdueInvoices: sql<number>`count(*) filter (where ${invoices.status} = 'open' and ${invoices.dueDate} < ${today})`.mapWith(Number),
          overdueStudents: sql<number>`count(distinct ${invoices.studentId}) filter (where ${invoices.status} = 'open' and ${invoices.dueDate} < ${today})`.mapWith(Number),
        })
        .from(invoices)
        .where(and(eq(invoices.academicYearId, year.id), inArray(invoices.status, ['open', 'paid'])));
      const byMonth = await tx
        .select({ month: sql<string>`to_char(${payments.paidOn}, 'YYYY-MM')`, amount: sql<number>`sum(${payments.amount})`.mapWith(Number), count: sql<number>`count(*)`.mapWith(Number) })
        .from(payments)
        .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
        .where(eq(invoices.academicYearId, year.id))
        .groupBy(sql`to_char(${payments.paidOn}, 'YYYY-MM')`)
        .orderBy(sql`to_char(${payments.paidOn}, 'YYYY-MM')`);
      const byClass = await tx
        .select({
          classId: classes.id,
          className: classes.name,
          level: classes.level,
          students: sql<number>`count(distinct ${invoices.studentId})`.mapWith(Number),
          billed: sql<number>`coalesce(sum(${invoices.total}), 0)`.mapWith(Number),
          collected: sql<number>`coalesce(sum(${invoices.paid}), 0)`.mapWith(Number),
          overdue: sql<number>`coalesce(sum(case when ${invoices.status} = 'open' and ${invoices.dueDate} < ${today} then ${invoices.total} - ${invoices.paid} else 0 end), 0)`.mapWith(Number),
        })
        .from(invoices)
        .innerJoin(enrollments, and(eq(enrollments.studentId, invoices.studentId), eq(enrollments.academicYearId, year.id), eq(enrollments.status, 'active')))
        .innerJoin(sections, eq(sections.id, enrollments.sectionId))
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(and(eq(invoices.academicYearId, year.id), inArray(invoices.status, ['open', 'paid'])))
        .groupBy(classes.id, classes.name, classes.level)
        .orderBy(asc(classes.level));
      const [recent] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number), amount: sql<number>`coalesce(sum(${payments.amount}), 0)`.mapWith(Number) }).from(payments).where(eq(payments.paidOn, today));
      const t = totals!;
      return {
        date: today,
        year: year.name,
        totals: { billed: num(t.billed), collected: num(t.collected), outstanding: num(t.billed - t.collected), invoices: t.invoices, overdueAmount: num(t.overdueAmount), overdueInvoices: t.overdueInvoices, overdueStudents: t.overdueStudents, collectedToday: num(recent?.amount ?? 0), paymentsToday: recent?.n ?? 0 },
        byMonth: byMonth.map((m) => ({ ...m, amount: num(m.amount) })),
        byClass: byClass.map((c) => ({ ...c, billed: num(c.billed), collected: num(c.collected), outstanding: num(c.billed - c.collected), overdue: num(c.overdue) })),
      };
    });
  }

  /** Students with overdue balances, oldest due first (RPT fee defaulters). */
  defaulters(sectionId?: string) {
    return this.tenantDb.run(async (tx) => {
      const institute = await loadInstitute(tx);
      const today = localDate(institute.timezone);
      const year = await this.fees.currentYear(tx);
      const rows = await tx
        .select({
          studentId: students.id,
          name: students.name,
          admissionNo: students.admissionNo,
          className: classes.name,
          sectionName: sections.name,
          overdue: sql<number>`sum(${invoices.total} - ${invoices.paid})`.mapWith(Number),
          invoices: sql<number>`count(*)`.mapWith(Number),
          oldestDue: sql<string>`min(${invoices.dueDate})`,
        })
        .from(invoices)
        .innerJoin(students, eq(students.id, invoices.studentId))
        .leftJoin(enrollments, and(eq(enrollments.studentId, invoices.studentId), eq(enrollments.academicYearId, year.id), eq(enrollments.status, 'active')))
        .leftJoin(sections, eq(sections.id, enrollments.sectionId))
        .leftJoin(classes, eq(classes.id, sections.classId))
        .where(and(eq(invoices.academicYearId, year.id), eq(invoices.status, 'open'), lt(invoices.dueDate, today), sectionId ? eq(sections.id, sectionId) : undefined))
        .groupBy(students.id, students.name, students.admissionNo, classes.name, sections.name)
        .orderBy(sql`min(${invoices.dueDate})`, asc(students.name));
      const phones = rows.length
        ? await tx
            .select({ studentId: studentGuardians.studentId, phone: users.phone })
            .from(studentGuardians)
            .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
            .innerJoin(users, eq(users.id, guardians.userId))
            .where(inArray(studentGuardians.studentId, rows.map((r) => r.studentId)))
        : [];
      return rows.map((r) => ({ ...r, overdue: num(r.overdue), guardianPhone: phones.find((p) => p.studentId === r.studentId)?.phone ?? null }));
    });
  }

  /** One WhatsApp reminder per student with dues (overdue only by default). */
  remind(input: FeeRemindersInput) {
    return this.tenantDb.run(async (tx) => {
      const institute = await loadInstitute(tx);
      const today = localDate(institute.timezone);
      const year = await this.fees.currentYear(tx);
      const rows = await tx
        .select({ studentId: invoices.studentId, amount: sql<number>`sum(${invoices.total} - ${invoices.paid})`.mapWith(Number), dueDate: sql<string>`min(${invoices.dueDate})` })
        .from(invoices)
        .leftJoin(enrollments, and(eq(enrollments.studentId, invoices.studentId), eq(enrollments.academicYearId, year.id), eq(enrollments.status, 'active')))
        .where(and(eq(invoices.academicYearId, year.id), eq(invoices.status, 'open'), gt(sql`${invoices.total} - ${invoices.paid}`, 0), input.overdueOnly ? lt(invoices.dueDate, today) : undefined, input.sectionId ? eq(enrollments.sectionId, input.sectionId) : undefined))
        .groupBy(invoices.studentId);
      for (const r of rows) await this.notifications.emit(tx, 'fee.reminder', { studentId: r.studentId, amount: num(r.amount), dueDate: r.dueDate, link: `${this.config.PUBLIC_APP_URL}/parent/fees` });
      await this.audit.record(tx, { action: 'fees.remind', entity: 'institute', entityId: currentTenant().instituteId, after: { students: rows.length, ...input } });
      return { students: rows.length, amount: num(rows.reduce((n, r) => n + r.amount, 0)) };
    });
  }

  // --- family ---

  async forChild(tx: Tx, studentId: string) {
    const institute = await loadInstitute(tx);
    const today = localDate(institute.timezone);
    const rows = await tx.select({ ...invoiceColumns, lines: invoices.lines }).from(invoices).innerJoin(students, eq(students.id, invoices.studentId)).where(and(eq(invoices.studentId, studentId), inArray(invoices.status, ['open', 'paid']))).orderBy(asc(invoices.dueDate));
    const paid = await tx
      .select({ id: payments.id, receiptNo: payments.receiptNo, amount: payments.amount, method: payments.method, paidOn: payments.paidOn, invoiceNumber: invoices.number, invoiceTitle: invoices.title })
      .from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .where(eq(payments.studentId, studentId))
      .orderBy(desc(payments.paidOn), desc(payments.createdAt));
    const shaped = rows.map((r) => this.shape(r, today));
    return {
      outstanding: num(shaped.reduce((n, r) => n + r.balance, 0)),
      overdue: num(shaped.filter((r) => r.overdue).reduce((n, r) => n + r.balance, 0)),
      nextDue: shaped.find((r) => r.status === 'open' && r.balance > 0) ?? null,
      invoices: shaped,
      payments: paid.map((p) => ({ ...p, amount: num(p.amount) })),
    };
  }

  /** A receipt for printing or sharing. */
  async receipt(tx: Tx, paymentId: string, studentId?: string) {
    const [row] = await tx
      .select({
        id: payments.id,
        receiptNo: payments.receiptNo,
        amount: payments.amount,
        method: payments.method,
        reference: payments.reference,
        paidOn: payments.paidOn,
        note: payments.note,
        receivedBy: users.name,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        invoiceTitle: invoices.title,
        invoiceTotal: invoices.total,
        invoicePaid: invoices.paid,
        lines: invoices.lines,
        studentId: students.id,
        studentName: students.name,
        admissionNo: students.admissionNo,
        instituteName: institutes.name,
        yearName: academicYears.name,
      })
      .from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .innerJoin(students, eq(students.id, payments.studentId))
      .innerJoin(institutes, eq(institutes.id, payments.instituteId))
      .innerJoin(academicYears, eq(academicYears.id, invoices.academicYearId))
      .leftJoin(users, eq(users.id, payments.receivedBy))
      .where(and(eq(payments.id, paymentId), studentId ? eq(payments.studentId, studentId) : undefined));
    if (!row) throw new AppError('not_found', 'Receipt not found');
    const [enrolment] = await tx.select({ className: classes.name, sectionName: sections.name }).from(enrollments).innerJoin(sections, eq(sections.id, enrollments.sectionId)).innerJoin(classes, eq(classes.id, sections.classId)).where(and(eq(enrollments.studentId, row.studentId), eq(enrollments.status, 'active')));
    return { ...row, amount: num(row.amount), invoiceTotal: num(row.invoiceTotal), invoicePaid: num(row.invoicePaid), balance: num(num(row.invoiceTotal) - num(row.invoicePaid)), className: enrolment?.className ?? null, sectionName: enrolment?.sectionName ?? null };
  }
}
