import {
  academicYears,
  and,
  asc,
  classes,
  classSubjects,
  eq,
  inArray,
  leaveRequests,
  lte,
  gte,
  ne,
  periodSlots,
  sections,
  sql,
  staff,
  staffAttendance,
  subjects,
  substitutions,
  timetableEntries,
  type Tx,
  users,
} from '@erp/db';
import { AppError, type PeriodSlotsInput, type SetTimetableInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { TeachingScope } from '../academics/teaching-scope.js';
import { isoWeekday, loadInstitute, localDate } from '../common/institute.js';
import { currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';

export const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const slotColumns = { id: periodSlots.id, seq: periodSlots.seq, label: periodSlots.label, startTime: periodSlots.startTime, endTime: periodSlots.endTime, isBreak: periodSlots.isBreak };

const entryColumns = {
  id: timetableEntries.id,
  sectionId: timetableEntries.sectionId,
  sectionName: sections.name,
  className: classes.name,
  dayOfWeek: timetableEntries.dayOfWeek,
  slotId: timetableEntries.slotId,
  subjectId: timetableEntries.subjectId,
  subjectName: subjects.name,
  staffId: timetableEntries.staffId,
  staffName: users.name,
  room: timetableEntries.room,
};

/** Bell schedule and section timetables (ACA-03), teacher timetables (ACA-04). */
@Injectable()
export class TimetableService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly scope: TeachingScope,
    private readonly audit: AuditService,
  ) {}

  slots() {
    return this.tenantDb.run((tx) => this.slotsIn(tx));
  }

  slotsIn(tx: Tx) {
    return tx.select(slotColumns).from(periodSlots).orderBy(asc(periodSlots.seq));
  }

  /** Replaces the bell schedule. Order defines the sequence; removing a slot drops its periods. */
  setSlots(input: PeriodSlotsInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      for (let i = 1; i < input.slots.length; i++) {
        if (input.slots[i]!.startTime < input.slots[i - 1]!.endTime) throw new AppError('invalid', `"${input.slots[i]!.label}" starts before "${input.slots[i - 1]!.label}" ends`);
      }
      const existing = await this.slotsIn(tx);
      const keep: string[] = [];
      for (const [i, s] of input.slots.entries()) {
        const seq = i + 1;
        const current = existing.find((e) => e.seq === seq);
        if (current) {
          await tx.update(periodSlots).set({ label: s.label, startTime: s.startTime, endTime: s.endTime, isBreak: s.isBreak }).where(eq(periodSlots.id, current.id));
          keep.push(current.id);
        } else {
          const [row] = await tx.insert(periodSlots).values({ instituteId, seq, label: s.label, startTime: s.startTime, endTime: s.endTime, isBreak: s.isBreak }).returning({ id: periodSlots.id });
          keep.push(row!.id);
        }
      }
      const gone = existing.filter((e) => !keep.includes(e.id)).map((e) => e.id);
      if (gone.length) await tx.delete(periodSlots).where(inArray(periodSlots.id, gone));
      await this.audit.record(tx, { action: 'timetable.slots', entity: 'institute', entityId: instituteId, before: existing, after: input.slots });
      return this.slotsIn(tx);
    });
  }

  /** A section's week: slots, the institute's working days and one entry per filled cell. */
  section(sectionId: string) {
    return this.tenantDb.run((tx) => this.sectionIn(tx, sectionId));
  }

  private async sectionIn(tx: Tx, sectionId: string) {
    {
      const [section] = await tx
        .select({ id: sections.id, name: sections.name, classId: sections.classId, className: classes.name })
        .from(sections)
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(eq(sections.id, sectionId));
      if (!section) throw new AppError('not_found', 'Section not found');
      const { settings } = await loadInstitute(tx);
      return { section, days: settings.workingDays, slots: await this.slotsIn(tx), entries: await this.entriesFor(tx, { sectionId }) };
    }
  }

  /** Replaces a section's timetable. Rejects teacher clashes with other sections (ACA-04). */
  setSection(sectionId: string, input: SetTimetableInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const [section] = await tx.select({ id: sections.id, classId: sections.classId, name: sections.name, className: classes.name }).from(sections).innerJoin(classes, eq(classes.id, sections.classId)).where(eq(sections.id, sectionId));
      if (!section) throw new AppError('not_found', 'Section not found');
      const slots = await this.slotsIn(tx);
      const allowed = (await tx.select({ subjectId: classSubjects.subjectId }).from(classSubjects).where(eq(classSubjects.classId, section.classId))).map((r) => r.subjectId);
      const seen = new Set<string>();
      for (const e of input.entries) {
        const slot = slots.find((s) => s.id === e.slotId);
        if (!slot) throw new AppError('invalid', 'Unknown period slot');
        if (slot.isBreak) throw new AppError('invalid', `"${slot.label}" is a break`);
        if (!allowed.includes(e.subjectId)) throw new AppError('invalid', `That subject is not taught in ${section.className}`);
        const key = `${e.dayOfWeek}:${e.slotId}`;
        if (seen.has(key)) throw new AppError('invalid', `Two periods in the same cell (${DAY_NAMES[e.dayOfWeek]}, ${slot.label})`);
        seen.add(key);
      }
      const staffIds = [...new Set(input.entries.map((e) => e.staffId).filter((s): s is string => Boolean(s)))];
      if (staffIds.length) {
        const active = await tx.select({ id: staff.id }).from(staff).where(and(inArray(staff.id, staffIds), eq(staff.status, 'active')));
        if (active.length !== staffIds.length) throw new AppError('invalid', 'A teacher in the timetable is not an active staff member');
        const clashes = await tx
          .select({ staffName: users.name, dayOfWeek: timetableEntries.dayOfWeek, slotId: timetableEntries.slotId, staffId: timetableEntries.staffId, sectionName: sections.name, className: classes.name })
          .from(timetableEntries)
          .innerJoin(staff, eq(staff.id, timetableEntries.staffId))
          .innerJoin(users, eq(users.id, staff.userId))
          .innerJoin(sections, eq(sections.id, timetableEntries.sectionId))
          .innerJoin(classes, eq(classes.id, sections.classId))
          .where(and(ne(timetableEntries.sectionId, sectionId), inArray(timetableEntries.staffId, staffIds)));
        for (const e of input.entries) {
          const clash = clashes.find((c) => c.staffId === e.staffId && c.dayOfWeek === e.dayOfWeek && c.slotId === e.slotId);
          if (clash) {
            const slot = slots.find((s) => s.id === e.slotId)!;
            throw new AppError('conflict', `${clash.staffName} already teaches ${clash.className} ${clash.sectionName} on ${DAY_NAMES[e.dayOfWeek]}, ${slot.label}`);
          }
        }
      }
      const before = await this.entriesFor(tx, { sectionId });
      await tx.delete(timetableEntries).where(eq(timetableEntries.sectionId, sectionId));
      if (input.entries.length) {
        await tx.insert(timetableEntries).values(input.entries.map((e) => ({ instituteId, sectionId, dayOfWeek: e.dayOfWeek, slotId: e.slotId, subjectId: e.subjectId, staffId: e.staffId, room: e.room })));
      }
      await this.audit.record(tx, { action: 'timetable.set', entity: 'section', entityId: sectionId, before: { entries: before.length }, after: { entries: input.entries.length } });
      return this.sectionIn(tx, sectionId);
    });
  }

  async entriesFor(tx: Tx, filter: { sectionId?: string; staffId?: string; dayOfWeek?: number }) {
    return tx
      .select(entryColumns)
      .from(timetableEntries)
      .innerJoin(sections, eq(sections.id, timetableEntries.sectionId))
      .innerJoin(classes, eq(classes.id, sections.classId))
      .innerJoin(subjects, eq(subjects.id, timetableEntries.subjectId))
      .leftJoin(staff, eq(staff.id, timetableEntries.staffId))
      .leftJoin(users, eq(users.id, staff.userId))
      .where(
        and(
          filter.sectionId ? eq(timetableEntries.sectionId, filter.sectionId) : undefined,
          filter.staffId ? eq(timetableEntries.staffId, filter.staffId) : undefined,
          filter.dayOfWeek ? eq(timetableEntries.dayOfWeek, filter.dayOfWeek) : undefined,
        ),
      )
      .orderBy(asc(timetableEntries.dayOfWeek), asc(classes.level), asc(sections.name));
  }

  /** A teacher's week plus what changes on one date: periods they cover and periods covered for them. */
  forStaff(staffId: string, date?: string) {
    return this.tenantDb.run((tx) => this.forStaffIn(tx, staffId, date));
  }

  /** The signed-in teacher's own timetable (teacher app). */
  mine(date?: string) {
    return this.tenantDb.run(async (tx) => {
      const me = await this.scope.staffId(tx);
      if (!me) throw new AppError('forbidden', 'Only staff members have a timetable');
      return this.forStaffIn(tx, me, date);
    });
  }

  private async forStaffIn(tx: Tx, staffId: string, date?: string) {
    const institute = await loadInstitute(tx);
    const day = date ?? localDate(institute.timezone);
    const entries = await this.entriesFor(tx, { staffId });
    const subs = await tx
      .select({ id: substitutions.id, timetableEntryId: substitutions.timetableEntryId, absentStaffId: substitutions.absentStaffId, substituteStaffId: substitutions.substituteStaffId, note: substitutions.note })
      .from(substitutions)
      .where(and(eq(substitutions.date, day), sql`(${substitutions.substituteStaffId} = ${staffId} or ${substitutions.absentStaffId} = ${staffId})`));
    const subEntries = subs.length ? await this.entriesById(tx, subs.map((s) => s.timetableEntryId)) : [];
    const names = subs.length ? await this.staffNames(tx, subs.flatMap((s) => [s.absentStaffId, s.substituteStaffId])) : new Map<string, string>();
    return {
      staffId,
      date: day,
      dayOfWeek: isoWeekday(day),
      days: institute.settings.workingDays,
      slots: await this.slotsIn(tx),
      entries,
      /** Extra periods this teacher takes on `date`. */
      covering: subs.filter((s) => s.substituteStaffId === staffId).map((s) => ({ ...subEntries.find((e) => e.id === s.timetableEntryId)!, substitutionId: s.id, absentName: names.get(s.absentStaffId) ?? null, note: s.note })),
      /** This teacher's own periods someone else takes on `date`. */
      coveredBy: subs.filter((s) => s.absentStaffId === staffId).map((s) => ({ entryId: s.timetableEntryId, substituteName: names.get(s.substituteStaffId) ?? null })),
    };
  }

  async entriesById(tx: Tx, ids: string[]) {
    if (!ids.length) return [];
    return tx
      .select({ ...entryColumns, slotLabel: periodSlots.label, startTime: periodSlots.startTime, endTime: periodSlots.endTime })
      .from(timetableEntries)
      .innerJoin(sections, eq(sections.id, timetableEntries.sectionId))
      .innerJoin(classes, eq(classes.id, sections.classId))
      .innerJoin(subjects, eq(subjects.id, timetableEntries.subjectId))
      .innerJoin(periodSlots, eq(periodSlots.id, timetableEntries.slotId))
      .leftJoin(staff, eq(staff.id, timetableEntries.staffId))
      .leftJoin(users, eq(users.id, staff.userId))
      .where(inArray(timetableEntries.id, ids));
  }

  async staffNames(tx: Tx, ids: string[]) {
    const rows = await tx.select({ id: staff.id, name: users.name }).from(staff).innerJoin(users, eq(users.id, staff.userId)).where(inArray(staff.id, [...new Set(ids)]));
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** The family view of a child's section timetable (read-only). */
  forSection(tx: Tx, sectionId: string | null) {
    return (async () => {
      const { settings } = await loadInstitute(tx);
      return { days: settings.workingDays, slots: await this.slotsIn(tx), entries: sectionId ? await this.entriesFor(tx, { sectionId }) : [] };
    })();
  }

  /**
   * The office's cover sheet for one day: every period of an absent teacher, who already covers
   * it, and colleagues free in that slot (lightest load first).
   */
  coverSheet(date?: string) {
    return this.tenantDb.run(async (tx) => {
      const institute = await loadInstitute(tx);
      const day = date ?? localDate(institute.timezone);
      const dayOfWeek = isoWeekday(day);
      const slots = await this.slotsIn(tx);
      const absentRows = await tx
        .select({ staffId: staff.id, name: users.name, status: staffAttendance.status })
        .from(staffAttendance)
        .innerJoin(staff, eq(staff.id, staffAttendance.staffId))
        .innerJoin(users, eq(users.id, staff.userId))
        .where(and(eq(staffAttendance.date, day), inArray(staffAttendance.status, ['absent', 'leave', 'half_day'])));
      const leaveRows = await tx
        .select({ staffId: staff.id, name: users.name })
        .from(leaveRequests)
        .innerJoin(staff, eq(staff.id, leaveRequests.staffId))
        .innerJoin(users, eq(users.id, staff.userId))
        .where(and(eq(leaveRequests.status, 'approved'), lte(leaveRequests.startDate, day), gte(leaveRequests.endDate, day)));
      const absent = new Map<string, { staffId: string; name: string; status: string }>();
      for (const r of leaveRows) absent.set(r.staffId, { ...r, status: 'leave' });
      for (const r of absentRows) absent.set(r.staffId, r);
      if (!absent.size) return { date: day, dayOfWeek, working: institute.settings.workingDays.includes(dayOfWeek), slots, absent: [] };

      const [year] = await tx.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true));
      const periods = (await this.entriesFor(tx, { dayOfWeek })).filter((e) => e.staffId && absent.has(e.staffId));
      const subs = await tx.select({ id: substitutions.id, timetableEntryId: substitutions.timetableEntryId, substituteStaffId: substitutions.substituteStaffId }).from(substitutions).where(eq(substitutions.date, day));
      const busy = await this.entriesFor(tx, { dayOfWeek });
      const teachers = await tx
        .select({ id: staff.id, name: users.name })
        .from(staff)
        .innerJoin(users, eq(users.id, staff.userId))
        .where(and(eq(staff.status, 'active'), year ? sql`exists (select 1 from teacher_assignments ta join sections s on s.id = ta.section_id where ta.staff_id = ${staff.id} and s.academic_year_id = ${year.id}) or exists (select 1 from sections s where s.class_teacher_id = ${staff.id} and s.academic_year_id = ${year.id}) or exists (select 1 from timetable_entries te where te.staff_id = ${staff.id})` : undefined))
        .orderBy(asc(users.name));
      const names = new Map([...teachers.map((t) => [t.id, t.name] as const), ...(await this.staffNames(tx, subs.map((s) => s.substituteStaffId)))]);
      const load = (id: string) => busy.filter((b) => b.staffId === id).length + subs.filter((s) => s.substituteStaffId === id).length;

      const result = [...absent.values()].map((a) => ({
        ...a,
        periods: periods
          .filter((p) => p.staffId === a.staffId)
          .map((p) => {
            const slot = slots.find((s) => s.id === p.slotId)!;
            const sub = subs.find((s) => s.timetableEntryId === p.id);
            const free = teachers
              .filter((t) => t.id !== a.staffId && !absent.has(t.id))
              .filter((t) => !busy.some((b) => b.staffId === t.id && b.slotId === p.slotId))
              .filter((t) => !subs.some((s) => s.substituteStaffId === t.id && busy.find((b) => b.id === s.timetableEntryId)?.slotId === p.slotId))
              .map((t) => ({ staffId: t.id, name: t.name, periodsToday: load(t.id) }))
              .sort((x, y) => x.periodsToday - y.periodsToday || x.name.localeCompare(y.name))
              .slice(0, 6);
            return {
              entryId: p.id,
              slotId: p.slotId,
              slotLabel: slot.label,
              startTime: slot.startTime,
              sectionId: p.sectionId,
              sectionName: `${p.className} · ${p.sectionName}`,
              subjectName: p.subjectName,
              substitution: sub ? { id: sub.id, staffId: sub.substituteStaffId, name: names.get(sub.substituteStaffId) ?? null } : null,
              suggestions: free,
            };
          })
          .sort((x, y) => x.startTime.localeCompare(y.startTime)),
      }));
      return { date: day, dayOfWeek, working: institute.settings.workingDays.includes(dayOfWeek), slots, absent: result };
    });
  }

  /** Staff who teach somewhere this year (for pickers). */
  teachingStaff() {
    return this.tenantDb.run((tx) =>
      tx
        .select({ id: staff.id, name: users.name, designation: staff.designation })
        .from(staff)
        .innerJoin(users, eq(users.id, staff.userId))
        .where(eq(staff.status, 'active'))
        .orderBy(asc(users.name)),
    );
  }
}
