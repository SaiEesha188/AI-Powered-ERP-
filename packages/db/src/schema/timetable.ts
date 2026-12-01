// Timetable (ACA-03/04), staff attendance and leave (M09) and period substitutions.
// A bell schedule (period slots) is institute-wide; each section has one entry per weekday and
// slot. When a teacher is absent, the office covers their periods with substitutions.
import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sections, staff, subjects } from './academics.js';
import { users } from './identity.js';
import { institutes, timestamps } from './platform.js';

const instituteId = () =>
  uuid('institute_id')
    .notNull()
    .references(() => institutes.id, { onDelete: 'cascade' });

/** The bell schedule: "Period 1 08:00–08:40", "Break", ... Times are local "HH:MM". */
export const periodSlots = pgTable(
  'period_slots',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    seq: integer().notNull(),
    label: text().notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    isBreak: boolean('is_break').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    unique('period_slots_id_institute').on(t.id, t.instituteId),
    uniqueIndex('period_slots_institute_seq').on(t.instituteId, t.seq),
    check('period_slots_times', sql`${t.endTime} > ${t.startTime}`),
  ],
);

export const timetableEntries = pgTable(
  'timetable_entries',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    sectionId: uuid('section_id').notNull(),
    /** ISO weekday: 1 = Monday ... 7 = Sunday. */
    dayOfWeek: integer('day_of_week').notNull(),
    slotId: uuid('slot_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    staffId: uuid('staff_id'),
    room: text(),
    ...timestamps,
  },
  (t) => [
    unique('timetable_entries_id_institute').on(t.id, t.instituteId),
    foreignKey({ name: 'timetable_entries_section_fk', columns: [t.sectionId, t.instituteId], foreignColumns: [sections.id, sections.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'timetable_entries_slot_fk', columns: [t.slotId, t.instituteId], foreignColumns: [periodSlots.id, periodSlots.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'timetable_entries_subject_fk', columns: [t.subjectId, t.instituteId], foreignColumns: [subjects.id, subjects.instituteId] }),
    foreignKey({ name: 'timetable_entries_staff_fk', columns: [t.staffId, t.instituteId], foreignColumns: [staff.id, staff.instituteId] }).onDelete('set null'),
    uniqueIndex('timetable_entries_section_day_slot').on(t.sectionId, t.dayOfWeek, t.slotId),
    // A teacher is in one place at a time (ACA-04).
    uniqueIndex('timetable_entries_staff_day_slot').on(t.staffId, t.dayOfWeek, t.slotId).where(sql`${t.staffId} is not null`),
    check('timetable_entries_day', sql`${t.dayOfWeek} between 1 and 7`),
  ],
);

export const leaveTypes = pgTable(
  'leave_types',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    name: text().notNull(),
    code: text().notNull(),
    daysPerYear: integer('days_per_year').notNull(),
    paid: boolean().notNull().default(true),
    ...timestamps,
  },
  (t) => [unique('leave_types_id_institute').on(t.id, t.instituteId), uniqueIndex('leave_types_institute_code').on(t.instituteId, t.code)],
);

export const leaveStatus = pgEnum('leave_status', ['pending', 'approved', 'rejected', 'cancelled']);

export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    staffId: uuid('staff_id').notNull(),
    leaveTypeId: uuid('leave_type_id').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    /** Working days covered, computed when applied (holidays and weekly offs excluded). */
    days: integer().notNull(),
    reason: text().notNull(),
    status: leaveStatus().notNull().default('pending'),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionNote: text('decision_note'),
    ...timestamps,
  },
  (t) => [
    unique('leave_requests_id_institute').on(t.id, t.instituteId),
    foreignKey({ name: 'leave_requests_staff_fk', columns: [t.staffId, t.instituteId], foreignColumns: [staff.id, staff.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'leave_requests_type_fk', columns: [t.leaveTypeId, t.instituteId], foreignColumns: [leaveTypes.id, leaveTypes.instituteId] }),
    check('leave_requests_dates', sql`${t.endDate} >= ${t.startDate}`),
    index('leave_requests_staff').on(t.staffId, t.startDate),
    index('leave_requests_institute_status').on(t.instituteId, t.status),
  ],
);

export const staffAttendanceStatus = pgEnum('staff_attendance_status', ['present', 'absent', 'half_day', 'leave']);

/** One row per staff member per day once marked; approved leave writes 'leave' rows itself. */
export const staffAttendance = pgTable(
  'staff_attendance',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    staffId: uuid('staff_id').notNull(),
    date: date().notNull(),
    status: staffAttendanceStatus().notNull(),
    checkIn: text('check_in'),
    remark: text(),
    leaveRequestId: uuid('leave_request_id'),
    markedBy: uuid('marked_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({ name: 'staff_attendance_staff_fk', columns: [t.staffId, t.instituteId], foreignColumns: [staff.id, staff.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'staff_attendance_leave_fk', columns: [t.leaveRequestId, t.instituteId], foreignColumns: [leaveRequests.id, leaveRequests.instituteId] }).onDelete('set null'),
    uniqueIndex('staff_attendance_staff_date').on(t.staffId, t.date),
    index('staff_attendance_institute_date').on(t.instituteId, t.date),
  ],
);

/** A colleague takes one period of an absent teacher on one day. */
export const substitutions = pgTable(
  'substitutions',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    date: date().notNull(),
    timetableEntryId: uuid('timetable_entry_id').notNull(),
    absentStaffId: uuid('absent_staff_id').notNull(),
    substituteStaffId: uuid('substitute_staff_id').notNull(),
    note: text(),
    createdBy: uuid('created_by').references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({ name: 'substitutions_entry_fk', columns: [t.timetableEntryId, t.instituteId], foreignColumns: [timetableEntries.id, timetableEntries.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'substitutions_absent_fk', columns: [t.absentStaffId, t.instituteId], foreignColumns: [staff.id, staff.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'substitutions_substitute_fk', columns: [t.substituteStaffId, t.instituteId], foreignColumns: [staff.id, staff.instituteId] }).onDelete('cascade'),
    uniqueIndex('substitutions_entry_date').on(t.timetableEntryId, t.date),
    index('substitutions_institute_date').on(t.instituteId, t.date),
    index('substitutions_substitute_date').on(t.substituteStaffId, t.date),
  ],
);
