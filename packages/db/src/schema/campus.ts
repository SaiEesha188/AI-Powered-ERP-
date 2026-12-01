// Campus life: parent-teacher meeting slots and bookings, and the gate register (visitors,
// early pickups, late arrivals).
import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { staff } from './academics.js';
import { calendarEvents } from './calendar.js';
import { users } from './identity.js';
import { institutes, timestamps } from './platform.js';
import { students } from './students.js';

const instituteId = () =>
  uuid('institute_id')
    .notNull()
    .references(() => institutes.id, { onDelete: 'cascade' });

/** A teacher's bookable window on a PTM day. */
export const ptmSlots = pgTable(
  'ptm_slots',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    eventId: uuid('event_id').notNull(),
    staffId: uuid('staff_id').notNull(),
    date: date().notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    capacity: integer().notNull().default(1),
    ...timestamps,
  },
  (t) => [
    unique('ptm_slots_id_institute').on(t.id, t.instituteId),
    foreignKey({ name: 'ptm_slots_event_fk', columns: [t.eventId, t.instituteId], foreignColumns: [calendarEvents.id, calendarEvents.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'ptm_slots_staff_fk', columns: [t.staffId, t.instituteId], foreignColumns: [staff.id, staff.instituteId] }).onDelete('cascade'),
    uniqueIndex('ptm_slots_staff_start').on(t.eventId, t.staffId, t.date, t.startTime),
    index('ptm_slots_event').on(t.eventId),
    check('ptm_slots_times', sql`${t.endTime} > ${t.startTime}`),
    check('ptm_slots_capacity', sql`${t.capacity} between 1 and 20`),
  ],
);

export const ptmBookingStatus = pgEnum('ptm_booking_status', ['booked', 'cancelled']);

export const ptmBookings = pgTable(
  'ptm_bookings',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    slotId: uuid('slot_id').notNull(),
    studentId: uuid('student_id').notNull(),
    bookedBy: uuid('booked_by').references(() => users.id),
    note: text(),
    status: ptmBookingStatus().notNull().default('booked'),
    ...timestamps,
  },
  (t) => [
    unique('ptm_bookings_id_institute').on(t.id, t.instituteId),
    foreignKey({ name: 'ptm_bookings_slot_fk', columns: [t.slotId, t.instituteId], foreignColumns: [ptmSlots.id, ptmSlots.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'ptm_bookings_student_fk', columns: [t.studentId, t.instituteId], foreignColumns: [students.id, students.instituteId] }).onDelete('cascade'),
    uniqueIndex('ptm_bookings_slot_student').on(t.slotId, t.studentId).where(sql`${t.status} = 'booked'`),
    index('ptm_bookings_student').on(t.studentId),
  ],
);

export const gateEntryKind = pgEnum('gate_entry_kind', ['visitor', 'early_pickup', 'late_arrival']);

/** One line in the gate register. Pickups and late arrivals point at the student concerned. */
export const gateEntries = pgTable(
  'gate_entries',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    kind: gateEntryKind().notNull().default('visitor'),
    name: text().notNull(),
    phone: text(),
    purpose: text(),
    toMeet: text('to_meet'),
    studentId: uuid('student_id'),
    badgeNo: text('badge_no'),
    inAt: timestamp('in_at', { withTimezone: true }).notNull().defaultNow(),
    outAt: timestamp('out_at', { withTimezone: true }),
    note: text(),
    loggedBy: uuid('logged_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({ name: 'gate_entries_student_fk', columns: [t.studentId, t.instituteId], foreignColumns: [students.id, students.instituteId] }).onDelete('set null'),
    index('gate_entries_institute_in').on(t.instituteId, t.inAt),
  ],
);
