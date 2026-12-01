import { academicYears, and, asc, calendarEventClasses, calendarEvents, classes, enrollments, eq, gte, inArray, ptmBookings, ptmSlots, sections, sql, staff, students, teacherAssignments, type Tx, users } from '@erp/db';
import { AppError, type CreatePtmSlotsInput, type PtmBookInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { TeachingScope } from '../academics/teaching-scope.js';
import { loadInstitute, localDate } from '../common/institute.js';
import { currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';

const slotColumns = { id: ptmSlots.id, eventId: ptmSlots.eventId, staffId: ptmSlots.staffId, date: ptmSlots.date, startTime: ptmSlots.startTime, endTime: ptmSlots.endTime, capacity: ptmSlots.capacity };

function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Parent-teacher meeting slots per teacher, booked by families from the parent app. */
@Injectable()
export class PtmService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly scope: TeachingScope,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** PTM events (approved, from today on) with how many slots and bookings each has. */
  events() {
    return this.tenantDb.run(async (tx) => {
      const today = localDate((await loadInstitute(tx)).timezone);
      const rows = await tx
        .select({ id: calendarEvents.id, title: calendarEvents.title, description: calendarEvents.description, startDate: calendarEvents.startDate, endDate: calendarEvents.endDate, scope: calendarEvents.scope })
        .from(calendarEvents)
        .where(and(eq(calendarEvents.type, 'ptm'), eq(calendarEvents.status, 'approved'), gte(calendarEvents.endDate, today)))
        .orderBy(asc(calendarEvents.startDate));
      const stats = rows.length
        ? await tx
            .select({ eventId: ptmSlots.eventId, slots: sql<number>`count(distinct ${ptmSlots.id})`.mapWith(Number), teachers: sql<number>`count(distinct ${ptmSlots.staffId})`.mapWith(Number), bookings: sql<number>`count(${ptmBookings.id}) filter (where ${ptmBookings.status} = 'booked')`.mapWith(Number) })
            .from(ptmSlots)
            .leftJoin(ptmBookings, eq(ptmBookings.slotId, ptmSlots.id))
            .where(inArray(ptmSlots.eventId, rows.map((r) => r.id)))
            .groupBy(ptmSlots.eventId)
        : [];
      return rows.map((r) => ({ ...r, ...(stats.find((s) => s.eventId === r.id) ?? { slots: 0, teachers: 0, bookings: 0 }) }));
    });
  }

  /** One event with every teacher's slots and who booked them (office and teachers). */
  event(eventId: string) {
    return this.tenantDb.run(async (tx) => {
      const [event] = await tx.select({ id: calendarEvents.id, title: calendarEvents.title, startDate: calendarEvents.startDate, endDate: calendarEvents.endDate }).from(calendarEvents).where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.type, 'ptm')));
      if (!event) throw new AppError('not_found', 'PTM not found');
      const slots = await tx.select({ ...slotColumns, staffName: users.name }).from(ptmSlots).innerJoin(staff, eq(staff.id, ptmSlots.staffId)).innerJoin(users, eq(users.id, staff.userId)).where(eq(ptmSlots.eventId, eventId)).orderBy(asc(users.name), asc(ptmSlots.date), asc(ptmSlots.startTime));
      const bookings = slots.length ? await this.bookingsFor(tx, slots.map((s) => s.id)) : [];
      const teachers = new Map<string, { staffId: string; staffName: string; slots: (typeof slots[number] & { bookings: typeof bookings })[] }>();
      for (const s of slots) {
        const t = teachers.get(s.staffId) ?? { staffId: s.staffId, staffName: s.staffName, slots: [] };
        t.slots.push({ ...s, bookings: bookings.filter((b) => b.slotId === s.id) });
        teachers.set(s.staffId, t);
      }
      return { event, teachers: [...teachers.values()] };
    });
  }

  private bookingsFor(tx: Tx, slotIds: string[]) {
    return tx
      .select({ id: ptmBookings.id, slotId: ptmBookings.slotId, studentId: ptmBookings.studentId, studentName: students.name, note: ptmBookings.note, className: classes.name, sectionName: sections.name })
      .from(ptmBookings)
      .innerJoin(students, eq(students.id, ptmBookings.studentId))
      .leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.status, 'active'), inArray(enrollments.academicYearId, tx.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isCurrent, true)))))
      .leftJoin(sections, eq(sections.id, enrollments.sectionId))
      .leftJoin(classes, eq(classes.id, sections.classId))
      .where(and(inArray(ptmBookings.slotId, slotIds), eq(ptmBookings.status, 'booked')))
      .orderBy(asc(students.name));
  }

  /** Cuts a time window into slots of `minutes` for each teacher; existing slots are kept. */
  createSlots(eventId: string, input: CreatePtmSlotsInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const [event] = await tx.select({ id: calendarEvents.id, startDate: calendarEvents.startDate, endDate: calendarEvents.endDate }).from(calendarEvents).where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.type, 'ptm')));
      if (!event) throw new AppError('not_found', 'PTM not found');
      if (input.date < event.startDate || input.date > event.endDate) throw new AppError('invalid', 'The date is outside the PTM days');
      const active = await tx.select({ id: staff.id }).from(staff).where(and(inArray(staff.id, input.staffIds), eq(staff.status, 'active')));
      if (active.length !== new Set(input.staffIds).size) throw new AppError('invalid', 'Unknown or inactive staff member');
      const values = [];
      for (const staffId of new Set(input.staffIds)) {
        for (let start = input.from; addMinutes(start, input.minutes) <= input.to; start = addMinutes(start, input.minutes)) {
          values.push({ instituteId, eventId, staffId, date: input.date, startTime: start, endTime: addMinutes(start, input.minutes), capacity: input.capacity });
        }
      }
      if (!values.length) throw new AppError('invalid', 'The window is shorter than one slot');
      const inserted = await tx.insert(ptmSlots).values(values).onConflictDoNothing({ target: [ptmSlots.eventId, ptmSlots.staffId, ptmSlots.date, ptmSlots.startTime] }).returning({ id: ptmSlots.id });
      await this.audit.record(tx, { action: 'ptm.slots', entity: 'calendar_event', entityId: eventId, after: { ...input, created: inserted.length } });
      return { created: inserted.length };
    });
  }

  deleteSlot(slotId: string) {
    return this.tenantDb.run(async (tx) => {
      const [booked] = await tx.select({ id: ptmBookings.id }).from(ptmBookings).where(and(eq(ptmBookings.slotId, slotId), eq(ptmBookings.status, 'booked'))).limit(1);
      if (booked) throw new AppError('conflict', 'This slot has a booking');
      await tx.delete(ptmSlots).where(eq(ptmSlots.id, slotId));
    });
  }

  /** Clears every unbooked slot of a teacher for an event. */
  clearSlots(eventId: string, staffId: string) {
    return this.tenantDb.run(async (tx) => {
      const booked = tx.select({ slotId: ptmBookings.slotId }).from(ptmBookings).where(eq(ptmBookings.status, 'booked'));
      const gone = await tx.delete(ptmSlots).where(and(eq(ptmSlots.eventId, eventId), eq(ptmSlots.staffId, staffId), sql`${ptmSlots.id} not in ${booked}`)).returning({ id: ptmSlots.id });
      return { removed: gone.length };
    });
  }

  /** The signed-in teacher's slots and bookings for upcoming PTMs. */
  mine() {
    return this.tenantDb.run(async (tx) => {
      const me = await this.scope.staffId(tx);
      if (!me) return [];
      const today = localDate((await loadInstitute(tx)).timezone);
      const slots = await tx
        .select({ ...slotColumns, title: calendarEvents.title })
        .from(ptmSlots)
        .innerJoin(calendarEvents, eq(calendarEvents.id, ptmSlots.eventId))
        .where(and(eq(ptmSlots.staffId, me), gte(ptmSlots.date, today)))
        .orderBy(asc(ptmSlots.date), asc(ptmSlots.startTime));
      const bookings = slots.length ? await this.bookingsFor(tx, slots.map((s) => s.id)) : [];
      const events = new Map<string, { eventId: string; title: string; date: string; slots: (typeof slots[number] & { bookings: typeof bookings })[] }>();
      for (const s of slots) {
        const e = events.get(s.eventId) ?? { eventId: s.eventId, title: s.title, date: s.date, slots: [] };
        e.slots.push({ ...s, bookings: bookings.filter((b) => b.slotId === s.id) });
        events.set(s.eventId, e);
      }
      return [...events.values()];
    });
  }

  // --- families ---

  /** Upcoming PTMs for a child with the teachers of their section and each teacher's free slots. */
  async forChild(tx: Tx, child: { id: string; sectionId: string | null; classId: string | null }) {
    const { userId } = currentTenant();
    const today = localDate((await loadInstitute(tx)).timezone);
    const events = await tx
      .select({ id: calendarEvents.id, title: calendarEvents.title, description: calendarEvents.description, startDate: calendarEvents.startDate, endDate: calendarEvents.endDate, scope: calendarEvents.scope })
      .from(calendarEvents)
      .where(and(eq(calendarEvents.type, 'ptm'), eq(calendarEvents.status, 'approved'), gte(calendarEvents.endDate, today)))
      .orderBy(asc(calendarEvents.startDate));
    const applicable = [];
    for (const e of events) {
      if (e.scope === 'classes') {
        if (!child.classId) continue;
        const [hit] = await tx.select({ c: calendarEventClasses.classId }).from(calendarEventClasses).where(and(eq(calendarEventClasses.eventId, e.id), eq(calendarEventClasses.classId, child.classId)));
        if (!hit) continue;
      }
      applicable.push(e);
    }
    if (!applicable.length || !child.sectionId) return [];
    const teachers = await tx
      .selectDistinct({ staffId: staff.id, name: users.name })
      .from(staff)
      .innerJoin(users, eq(users.id, staff.userId))
      .leftJoin(teacherAssignments, and(eq(teacherAssignments.staffId, staff.id), eq(teacherAssignments.sectionId, child.sectionId)))
      .leftJoin(sections, and(eq(sections.id, child.sectionId), eq(sections.classTeacherId, staff.id)))
      .where(sql`(${teacherAssignments.id} is not null or ${sections.id} is not null)`);
    const slots = await tx.select(slotColumns).from(ptmSlots).where(inArray(ptmSlots.eventId, applicable.map((e) => e.id))).orderBy(asc(ptmSlots.date), asc(ptmSlots.startTime));
    const counts = slots.length
      ? await tx.select({ slotId: ptmBookings.slotId, n: sql<number>`count(*)`.mapWith(Number) }).from(ptmBookings).where(and(inArray(ptmBookings.slotId, slots.map((s) => s.id)), eq(ptmBookings.status, 'booked'))).groupBy(ptmBookings.slotId)
      : [];
    const mine = slots.length ? await tx.select({ id: ptmBookings.id, slotId: ptmBookings.slotId, note: ptmBookings.note }).from(ptmBookings).where(and(inArray(ptmBookings.slotId, slots.map((s) => s.id)), eq(ptmBookings.studentId, child.id), eq(ptmBookings.status, 'booked'))) : [];
    void userId;
    return applicable.map((e) => ({
      ...e,
      teachers: teachers.map((t) => {
        const own = slots.filter((s) => s.eventId === e.id && s.staffId === t.staffId);
        return {
          ...t,
          booking: mine.map((m) => ({ ...m, slot: own.find((s) => s.id === m.slotId) })).find((m) => m.slot) ?? null,
          slots: own.map((s) => ({ id: s.id, date: s.date, startTime: s.startTime, endTime: s.endTime, free: Math.max(0, s.capacity - (counts.find((c) => c.slotId === s.id)?.n ?? 0)) })),
        };
      }),
    }));
  }

  book(child: { id: string; sectionId: string | null; classId: string | null }, slotId: string, input: PtmBookInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId, userId } = currentTenant();
      const [slot] = await tx.select(slotColumns).from(ptmSlots).where(eq(ptmSlots.id, slotId));
      if (!slot) throw new AppError('not_found', 'Slot not found');
      const events = await this.forChild(tx, child);
      const teacher = events.find((e) => e.id === slot.eventId)?.teachers.find((t) => t.staffId === slot.staffId);
      if (!teacher) throw new AppError('invalid', 'That teacher does not teach this student');
      if (teacher.booking) throw new AppError('conflict', `You already have a slot with ${teacher.name} at ${teacher.booking.slot?.startTime}`);
      const free = teacher.slots.find((s) => s.id === slotId)?.free ?? 0;
      if (free <= 0) throw new AppError('conflict', 'That slot has just been taken');
      const [row] = await tx.insert(ptmBookings).values({ instituteId, slotId, studentId: child.id, bookedBy: userId, note: input.note }).returning({ id: ptmBookings.id });
      await this.audit.record(tx, { action: 'ptm.book', entity: 'student', entityId: child.id, after: { slotId, note: input.note } });
      await this.notifications.emit(tx, 'ptm.booked', { bookingId: row!.id });
      return { id: row!.id, slot };
    });
  }

  cancel(child: { id: string }, bookingId: string) {
    return this.tenantDb.run(async (tx) => {
      const [row] = await tx.select({ id: ptmBookings.id, studentId: ptmBookings.studentId, status: ptmBookings.status }).from(ptmBookings).where(eq(ptmBookings.id, bookingId));
      if (!row || row.studentId !== child.id) throw new AppError('not_found', 'Booking not found');
      await tx.update(ptmBookings).set({ status: 'cancelled' }).where(eq(ptmBookings.id, bookingId));
      await this.audit.record(tx, { action: 'ptm.cancel', entity: 'student', entityId: child.id, after: { bookingId } });
    });
  }
}
