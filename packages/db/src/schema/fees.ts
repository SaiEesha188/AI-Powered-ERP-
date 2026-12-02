// Fees (M16): fee heads, a structure per class and year made of dated instalment lines,
// per-student assignment with a concession, invoices generated per instalment, and payments
// recorded at the counter with numbered receipts.
import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { classes } from './academics.js';
import { academicYears } from './calendar.js';
import { users } from './identity.js';
import { institutes, timestamps } from './platform.js';
import { students } from './students.js';

const instituteId = () =>
  uuid('institute_id')
    .notNull()
    .references(() => institutes.id, { onDelete: 'cascade' });

/** Per-institute running numbers (invoice and receipt series). */
export const counters = pgTable(
  'counters',
  {
    instituteId: instituteId(),
    key: text().notNull(),
    value: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.instituteId, t.key] })],
);

export const feeFrequency = pgEnum('fee_frequency', ['annual', 'term', 'monthly', 'one_time']);

export const feeHeads = pgTable(
  'fee_heads',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    name: text().notNull(),
    frequency: feeFrequency().notNull().default('term'),
    seq: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [unique('fee_heads_id_institute').on(t.id, t.instituteId), uniqueIndex('fee_heads_institute_name').on(t.instituteId, t.name)],
);

export const feeStructures = pgTable(
  'fee_structures',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    academicYearId: uuid('academic_year_id').notNull(),
    classId: uuid('class_id').notNull(),
    name: text().notNull(),
    ...timestamps,
  },
  (t) => [
    unique('fee_structures_id_institute').on(t.id, t.instituteId),
    foreignKey({ name: 'fee_structures_year_fk', columns: [t.academicYearId, t.instituteId], foreignColumns: [academicYears.id, academicYears.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'fee_structures_class_fk', columns: [t.classId, t.instituteId], foreignColumns: [classes.id, classes.instituteId] }).onDelete('cascade'),
    uniqueIndex('fee_structures_year_class').on(t.academicYearId, t.classId),
  ],
);

/** One instalment line: a head, an amount and when it falls due ("Tuition · Term 1 · 10 Apr"). */
export const feeStructureItems = pgTable(
  'fee_structure_items',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    structureId: uuid('structure_id').notNull(),
    headId: uuid('head_id').notNull(),
    label: text().notNull(),
    amount: numeric({ precision: 12, scale: 2 }).notNull(),
    dueDate: date('due_date').notNull(),
    seq: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique('fee_structure_items_id_institute').on(t.id, t.instituteId),
    foreignKey({ name: 'fee_structure_items_structure_fk', columns: [t.structureId, t.instituteId], foreignColumns: [feeStructures.id, feeStructures.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'fee_structure_items_head_fk', columns: [t.headId, t.instituteId], foreignColumns: [feeHeads.id, feeHeads.instituteId] }),
    index('fee_structure_items_structure').on(t.structureId),
    check('fee_structure_items_amount', sql`${t.amount} >= 0`),
  ],
);

/** A student's fee plan for the year: which structure applies and any concession. */
export const studentFees = pgTable(
  'student_fees',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    studentId: uuid('student_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    structureId: uuid('structure_id').notNull(),
    concessionPercent: numeric('concession_percent', { precision: 5, scale: 2 }).notNull().default('0'),
    concessionNote: text('concession_note'),
    ...timestamps,
  },
  (t) => [
    foreignKey({ name: 'student_fees_student_fk', columns: [t.studentId, t.instituteId], foreignColumns: [students.id, students.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'student_fees_structure_fk', columns: [t.structureId, t.instituteId], foreignColumns: [feeStructures.id, feeStructures.instituteId] }).onDelete('cascade'),
    uniqueIndex('student_fees_student_year').on(t.studentId, t.academicYearId),
    check('student_fees_concession', sql`${t.concessionPercent} between 0 and 100`),
  ],
);

export const invoiceStatus = pgEnum('invoice_status', ['open', 'paid', 'cancelled']);

export interface InvoiceLine {
  headName: string;
  label: string;
  amount: number;
  concession: number;
  net: number;
}

export const invoices = pgTable(
  'invoices',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    number: text().notNull(),
    studentId: uuid('student_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    /** The instalment this invoice bills; null for ad-hoc invoices. */
    structureItemId: uuid('structure_item_id'),
    title: text().notNull(),
    lines: jsonb().$type<InvoiceLine[]>().notNull().default([]),
    gross: numeric({ precision: 12, scale: 2 }).notNull(),
    concession: numeric({ precision: 12, scale: 2 }).notNull().default('0'),
    total: numeric({ precision: 12, scale: 2 }).notNull(),
    paid: numeric({ precision: 12, scale: 2 }).notNull().default('0'),
    dueDate: date('due_date').notNull(),
    status: invoiceStatus().notNull().default('open'),
    ...timestamps,
  },
  (t) => [
    unique('invoices_id_institute').on(t.id, t.instituteId),
    uniqueIndex('invoices_institute_number').on(t.instituteId, t.number),
    foreignKey({ name: 'invoices_student_fk', columns: [t.studentId, t.instituteId], foreignColumns: [students.id, students.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'invoices_item_fk', columns: [t.structureItemId, t.instituteId], foreignColumns: [feeStructureItems.id, feeStructureItems.instituteId] }).onDelete('set null'),
    uniqueIndex('invoices_student_item').on(t.studentId, t.structureItemId).where(sql`${t.structureItemId} is not null`),
    index('invoices_institute_due').on(t.instituteId, t.status, t.dueDate),
    index('invoices_student').on(t.studentId),
    check('invoices_amounts', sql`${t.paid} >= 0 and ${t.paid} <= ${t.total} and ${t.total} >= 0`),
  ],
);

export const paymentMethod = pgEnum('payment_method', ['cash', 'upi', 'card', 'cheque', 'bank_transfer', 'online']);

export const payments = pgTable(
  'payments',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    invoiceId: uuid('invoice_id').notNull(),
    studentId: uuid('student_id').notNull(),
    receiptNo: text('receipt_no').notNull(),
    amount: numeric({ precision: 12, scale: 2 }).notNull(),
    method: paymentMethod().notNull(),
    reference: text(),
    paidOn: date('paid_on').notNull(),
    note: text(),
    receivedBy: uuid('received_by').references(() => users.id),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    unique('payments_id_institute').on(t.id, t.instituteId),
    uniqueIndex('payments_institute_receipt').on(t.instituteId, t.receiptNo),
    foreignKey({ name: 'payments_invoice_fk', columns: [t.invoiceId, t.instituteId], foreignColumns: [invoices.id, invoices.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'payments_student_fk', columns: [t.studentId, t.instituteId], foreignColumns: [students.id, students.instituteId] }).onDelete('cascade'),
    index('payments_institute_date').on(t.instituteId, t.paidOn),
    index('payments_student').on(t.studentId),
    check('payments_amount', sql`${t.amount} > 0`),
  ],
);

export const paymentOrderStatus = pgEnum('payment_order_status', ['created', 'paid', 'failed', 'cancelled']);

/** An online payment attempt against one invoice, created before the family is sent to the gateway. */
export const paymentOrders = pgTable(
  'payment_orders',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    invoiceId: uuid('invoice_id').notNull(),
    studentId: uuid('student_id').notNull(),
    amount: numeric({ precision: 12, scale: 2 }).notNull(),
    provider: text().notNull(),
    providerOrderId: text('provider_order_id'),
    providerPaymentId: text('provider_payment_id'),
    status: paymentOrderStatus().notNull().default('created'),
    paymentId: uuid('payment_id'),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({ name: 'payment_orders_invoice_fk', columns: [t.invoiceId, t.instituteId], foreignColumns: [invoices.id, invoices.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'payment_orders_student_fk', columns: [t.studentId, t.instituteId], foreignColumns: [students.id, students.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'payment_orders_payment_fk', columns: [t.paymentId, t.instituteId], foreignColumns: [payments.id, payments.instituteId] }).onDelete('set null'),
    uniqueIndex('payment_orders_provider_order').on(t.provider, t.providerOrderId).where(sql`${t.providerOrderId} is not null`),
    index('payment_orders_invoice').on(t.invoiceId),
    check('payment_orders_amount', sql`${t.amount} > 0`),
  ],
);
