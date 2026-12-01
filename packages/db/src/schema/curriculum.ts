// Curriculum and syllabus tracking (M10): units planned per class subject for a year, and how
// far each section has got through them.
import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, integer, jsonb, pgEnum, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { classes, sections, staff, subjects } from './academics.js';
import { academicYears } from './calendar.js';
import { institutes, timestamps } from './platform.js';

const instituteId = () =>
  uuid('institute_id')
    .notNull()
    .references(() => institutes.id, { onDelete: 'cascade' });

export const syllabusUnits = pgTable(
  'syllabus_units',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    academicYearId: uuid('academic_year_id').notNull(),
    classId: uuid('class_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    seq: integer().notNull(),
    name: text().notNull(),
    topics: jsonb().$type<string[]>().notNull().default([]),
    plannedPeriods: integer('planned_periods'),
    /** When every section should have finished this unit; drives the "behind schedule" view. */
    targetDate: date('target_date'),
    ...timestamps,
  },
  (t) => [
    unique('syllabus_units_id_institute').on(t.id, t.instituteId),
    foreignKey({ name: 'syllabus_units_year_fk', columns: [t.academicYearId, t.instituteId], foreignColumns: [academicYears.id, academicYears.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'syllabus_units_class_fk', columns: [t.classId, t.instituteId], foreignColumns: [classes.id, classes.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'syllabus_units_subject_fk', columns: [t.subjectId, t.instituteId], foreignColumns: [subjects.id, subjects.instituteId] }).onDelete('cascade'),
    index('syllabus_units_class_subject').on(t.academicYearId, t.classId, t.subjectId, t.seq),
    check('syllabus_units_periods', sql`${t.plannedPeriods} is null or ${t.plannedPeriods} between 1 and 500`),
  ],
);

export const syllabusStatus = pgEnum('syllabus_status', ['not_started', 'in_progress', 'completed']);

export const syllabusProgress = pgTable(
  'syllabus_progress',
  {
    id: uuid().primaryKey().defaultRandom(),
    instituteId: instituteId(),
    unitId: uuid('unit_id').notNull(),
    sectionId: uuid('section_id').notNull(),
    status: syllabusStatus().notNull().default('not_started'),
    startedOn: date('started_on'),
    completedOn: date('completed_on'),
    note: text(),
    updatedBy: uuid('updated_by'),
    ...timestamps,
  },
  (t) => [
    foreignKey({ name: 'syllabus_progress_unit_fk', columns: [t.unitId, t.instituteId], foreignColumns: [syllabusUnits.id, syllabusUnits.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'syllabus_progress_section_fk', columns: [t.sectionId, t.instituteId], foreignColumns: [sections.id, sections.instituteId] }).onDelete('cascade'),
    foreignKey({ name: 'syllabus_progress_staff_fk', columns: [t.updatedBy, t.instituteId], foreignColumns: [staff.id, staff.instituteId] }).onDelete('set null'),
    uniqueIndex('syllabus_progress_unit_section').on(t.unitId, t.sectionId),
    index('syllabus_progress_section').on(t.sectionId),
  ],
);
