import {
  academicYears,
  and,
  asc,
  calendarEvents,
  desc,
  eq,
  gte,
  inArray,
  leaveRequests,
  leaveTypes,
  lte,
  ne,
  sql,
  staff,
  staffAttendance,
  type Tx,
  users,
} from '@erp/db';
import { AppError, type ApplyLeaveInput, type LeaveTypesInput, type MarkStaffAttendanceInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { TeachingScope } from '../academics/teaching-scope.js';
import { addDays, isoWeekday, loadInstitute, localDate } from '../common/institute.js';
import { currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';

const DEFAULT_LEAVE_TYPES = [
  { code: 'CL', name: 'Casual leave', daysPerYear: 12, paid: true },
  { code: 'SL', name: 'Sick leave', daysPerYear: 10, paid: true },
  { code: 'EL', name: 'Earned leave', daysPerYear: 15, paid: true },
];

const requestColumns = {
  id: leaveRequests.id,
  staffId: leaveRequests.staffId,
  staffName: users.name,
  leaveTypeId: leaveRequests.leaveTypeId,
  leaveType: leaveTypes.name,
  leaveCode: leaveTypes.code,
  startDate: leaveRequests.startDate,
  endDate: leaveRequests.endDate,
  days: leaveRequests.days,
  reason: leaveRequests.reason,
  status: leaveRequests.status,
  decidedAt: leaveRequests.decidedAt,
  decisionNote: leaveRequests.decisionNote,
  createdAt: leaveRequests.createdAt,
};

/** Staff attendance and leave (M09): daily marking, leave balances, applications and approvals. */
@Injectable()
export class StaffLeaveService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly scope: TeachingScope,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // --- leave types ---

  leaveTypes() {
    return this.tenantDb.run((tx) => this.ensureTypes(tx));
  }

  /** Seeds casual, sick and earned leave on first use. */
  async ensureTypes(tx: Tx) {
    const load = () => tx.select({ id: leaveTypes.id, name: leaveTypes.name, code: leaveTypes.code, daysPerYear: leaveTypes.daysPerYear, paid: leaveTypes.paid }).from(leaveTypes).orderBy(asc(leaveTypes.code));
    const rows = await load();
    if (rows.length) return rows;
    const { instituteId } = currentTenant();
    await tx.insert(leaveTypes).values(DEFAULT_LEAVE_TYPES.map((t) => ({ instituteId, ...t })));
    return load();
  }

  setLeaveTypes(input: LeaveTypesInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const existing = await this.ensureTypes(tx);
      const codes = new Set<string>();
      for (const t of input.types) {
        if (codes.has(t.code)) throw new AppError('invalid', `Code ${t.code} is used twice`);
        codes.add(t.code);
        const current = existing.find((e) => e.code === t.code);
        if (current) await tx.update(leaveTypes).set({ name: t.name, daysPerYear: t.daysPerYear, paid: t.paid }).where(eq(leaveTypes.id, current.id));
        else await tx.insert(leaveTypes).values({ instituteId, ...t });
      }
      for (const e of existing.filter((x) => !codes.has(x.code))) {
        const [used] = await tx.select({ id: leaveRequests.id }).from(leaveRequests).where(eq(leaveRequests.leaveTypeId, e.id)).limit(1);
        if (used) throw new AppError('conflict', `${e.name} has leave applications; it cannot be removed`);
        await tx.delete(leaveTypes).where(eq(leaveTypes.id, e.id));
      }
      await this.audit.record(tx, { action: 'leave.types', entity: 'institute', entityId: instituteId, before: existing, after: input.types });
      return this.ensureTypes(tx);
    });
  }

  // --- applications ---

  /** Working days between two dates for staff: weekly offs and approved all/staff holidays are skipped. */
  async workingDays(tx: Tx, from: string, to: string): Promise<string[]> {
    const { settings } = await loadInstitute(tx);
    const holidays = await tx
      .select({ startDate: calendarEvents.startDate, endDate: calendarEvents.endDate })
      .from(calendarEvents)
      .where(and(eq(calendarEvents.status, 'approved'), eq(calendarEvents.type, 'holiday'), ne(calendarEvents.scope, 'classes'), lte(calendarEvents.startDate, to), gte(calendarEvents.endDate, from)));
    const days: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (!settings.workingDays.includes(isoWeekday(d))) continue;
      if (holidays.some((h) => h.startDate <= d && h.endDate >= d)) continue;
      days.push(d);
    }
    return days;
  }

  apply(input: ApplyLeaveInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId } = currentTenant();
      const me = await this.scope.staffId(tx);
      if (!me) throw new AppError('forbidden', 'Only staff members can apply for leave');
      const types = await this.ensureTypes(tx);
      const type = types.find((t) => t.id === input.leaveTypeId);
      if (!type) throw new AppError('invalid', 'Unknown leave type');
      const days = (await this.workingDays(tx, input.startDate, input.endDate)).length;
      if (!days) throw new AppError('invalid', 'Those dates have no working days');
      const [overlap] = await tx
        .select({ id: leaveRequests.id })
        .from(leaveRequests)
        .where(and(eq(leaveRequests.staffId, me), inArray(leaveRequests.status, ['pending', 'approved']), lte(leaveRequests.startDate, input.endDate), gte(leaveRequests.endDate, input.startDate)))
        .limit(1);
      if (overlap) throw new AppError('conflict', 'You already have leave on those dates');
      const balance = (await this.balancesIn(tx, me)).find((b) => b.leaveTypeId === type.id)!;
      if (days > balance.remaining) throw new AppError('invalid', `Only ${balance.remaining} day${balance.remaining === 1 ? '' : 's'} of ${type.name} left this year`);
      const [row] = await tx.insert(leaveRequests).values({ instituteId, staffId: me, leaveTypeId: type.id, startDate: input.startDate, endDate: input.endDate, days, reason: input.reason }).returning({ id: leaveRequests.id });
      await this.audit.record(tx, { action: 'leave.apply', entity: 'leave_request', entityId: row!.id, after: { ...input, days } });
      return this.find(tx, row!.id);
    });
  }

  /** The signed-in staff member's balances and applications. */
  mine() {
    return this.tenantDb.run(async (tx) => {
      const me = await this.scope.staffId(tx);
      if (!me) throw new AppError('forbidden', 'Only staff members have leave');
      return { balances: await this.balancesIn(tx, me), requests: await this.listIn(tx, { staffId: me }) };
    });
  }

  cancel(id: string) {
    return this.tenantDb.run(async (tx) => {
      const me = await this.scope.staffId(tx);
      const row = await this.find(tx, id);
      if (row.staffId !== me) throw new AppError('forbidden', 'Not your application');
      if (row.status !== 'pending') throw new AppError('conflict', 'Only pending applications can be withdrawn');
      await tx.update(leaveRequests).set({ status: 'cancelled' }).where(eq(leaveRequests.id, id));
      await this.audit.record(tx, { action: 'leave.cancel', entity: 'leave_request', entityId: id });
      return this.find(tx, id);
    });
  }

  list(query: { status?: string; staffId?: string }) {
    return this.tenantDb.run((tx) => this.listIn(tx, query));
  }

  private listIn(tx: Tx, query: { status?: string; staffId?: string }) {
    return tx
      .select(requestColumns)
      .from(leaveRequests)
      .innerJoin(staff, eq(staff.id, leaveRequests.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(query.status ? eq(leaveRequests.status, query.status as 'pending') : undefined, query.staffId ? eq(leaveRequests.staffId, query.staffId) : undefined))
      .orderBy(desc(leaveRequests.createdAt));
  }

  async find(tx: Tx, id: string) {
    const [row] = await tx
      .select(requestColumns)
      .from(leaveRequests)
      .innerJoin(staff, eq(staff.id, leaveRequests.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(eq(leaveRequests.id, id));
    if (!row) throw new AppError('not_found', 'Leave application not found');
    return row;
  }

  /** Per type: entitlement, approved and pending days in the current academic year. */
  async balancesIn(tx: Tx, staffId: string) {
    const [year] = await tx.select({ startDate: academicYears.startDate, endDate: academicYears.endDate }).from(academicYears).where(eq(academicYears.isCurrent, true));
    const today = localDate((await loadInstitute(tx)).timezone);
    const from = year?.startDate ?? `${today.slice(0, 4)}-01-01`;
    const to = year?.endDate ?? `${today.slice(0, 4)}-12-31`;
    const used = await tx
      .select({ leaveTypeId: leaveRequests.leaveTypeId, status: leaveRequests.status, days: sql<number>`coalesce(sum(${leaveRequests.days}), 0)`.mapWith(Number) })
      .from(leaveRequests)
      .where(and(eq(leaveRequests.staffId, staffId), inArray(leaveRequests.status, ['approved', 'pending']), gte(leaveRequests.startDate, from), lte(leaveRequests.startDate, to)))
      .groupBy(leaveRequests.leaveTypeId, leaveRequests.status);
    return (await this.ensureTypes(tx)).map((t) => {
      const approved = used.find((u) => u.leaveTypeId === t.id && u.status === 'approved')?.days ?? 0;
      const pending = used.find((u) => u.leaveTypeId === t.id && u.status === 'pending')?.days ?? 0;
      return { leaveTypeId: t.id, name: t.name, code: t.code, daysPerYear: t.daysPerYear, used: approved, pending, remaining: Math.max(0, t.daysPerYear - approved - pending) };
    });
  }

  /** Approve or reject. Approval marks every working day as leave in staff attendance. */
  decide(id: string, approve: boolean, note?: string) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId, userId } = currentTenant();
      const row = await this.find(tx, id);
      if (row.status !== 'pending') throw new AppError('conflict', `This application is already ${row.status}`);
      await tx.update(leaveRequests).set({ status: approve ? 'approved' : 'rejected', decidedBy: userId, decidedAt: new Date(), decisionNote: note ?? null }).where(eq(leaveRequests.id, id));
      if (approve) {
        for (const date of await this.workingDays(tx, row.startDate, row.endDate)) {
          await tx
            .insert(staffAttendance)
            .values({ instituteId, staffId: row.staffId, date, status: 'leave', leaveRequestId: id, markedBy: userId })
            .onConflictDoUpdate({ target: [staffAttendance.staffId, staffAttendance.date], set: { status: 'leave', leaveRequestId: id, markedBy: userId, updatedAt: new Date() } });
        }
      }
      await this.audit.record(tx, { action: approve ? 'leave.approve' : 'leave.reject', entity: 'leave_request', entityId: id, before: { status: 'pending' }, after: { status: approve ? 'approved' : 'rejected', note } });
      await this.notifications.emit(tx, 'leave.decided', { leaveRequestId: id });
      return this.find(tx, id);
    });
  }

  // --- daily attendance ---

  /** Every active staff member with their mark for the day (null = not marked yet). */
  attendance(date?: string) {
    return this.tenantDb.run((tx) => this.attendanceIn(tx, date));
  }

  private async attendanceIn(tx: Tx, date?: string) {
    {
      const institute = await loadInstitute(tx);
      const day = date ?? localDate(institute.timezone);
      const rows = await tx
        .select({ staffId: staff.id, name: users.name, designation: staff.designation, employeeCode: staff.employeeCode, status: staffAttendance.status, checkIn: staffAttendance.checkIn, remark: staffAttendance.remark, leaveRequestId: staffAttendance.leaveRequestId })
        .from(staff)
        .innerJoin(users, eq(users.id, staff.userId))
        .leftJoin(staffAttendance, and(eq(staffAttendance.staffId, staff.id), eq(staffAttendance.date, day)))
        .where(eq(staff.status, 'active'))
        .orderBy(asc(users.name));
      const onLeave = await tx
        .select({ staffId: leaveRequests.staffId, leaveType: leaveTypes.name })
        .from(leaveRequests)
        .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
        .where(and(eq(leaveRequests.status, 'approved'), lte(leaveRequests.startDate, day), gte(leaveRequests.endDate, day)));
      const staffRows = rows.map((r) => ({ ...r, approvedLeave: onLeave.find((l) => l.staffId === r.staffId)?.leaveType ?? null }));
      const count = (s: string) => staffRows.filter((r) => r.status === s).length;
      return {
        date: day,
        working: institute.settings.workingDays.includes(isoWeekday(day)),
        totals: { staff: staffRows.length, marked: staffRows.filter((r) => r.status).length, present: count('present'), absent: count('absent'), halfDay: count('half_day'), leave: count('leave') },
        staff: staffRows,
      };
    }
  }

  mark(input: MarkStaffAttendanceInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId, userId } = currentTenant();
      const ids = input.records.map((r) => r.staffId);
      const active = await tx.select({ id: staff.id }).from(staff).where(and(inArray(staff.id, ids), eq(staff.status, 'active')));
      if (active.length !== new Set(ids).size) throw new AppError('invalid', 'Unknown or inactive staff member');
      for (const r of input.records) {
        await tx
          .insert(staffAttendance)
          .values({ instituteId, staffId: r.staffId, date: input.date, status: r.status, checkIn: r.checkIn, remark: r.remark, markedBy: userId })
          .onConflictDoUpdate({ target: [staffAttendance.staffId, staffAttendance.date], set: { status: r.status, checkIn: r.checkIn, remark: r.remark, markedBy: userId, updatedAt: new Date() } });
      }
      await this.audit.record(tx, { action: 'staff_attendance.mark', entity: 'institute', entityId: instituteId, after: { date: input.date, records: input.records.length } });
      return this.attendanceIn(tx, input.date);
    });
  }

  /** Per staff member over a range: days marked by status and a present-equivalent share. */
  report(from: string, to: string) {
    return this.tenantDb.run(async (tx) => {
      const working = (await this.workingDays(tx, from, to)).length;
      const rows = await tx
        .select({
          staffId: staff.id,
          name: users.name,
          designation: staff.designation,
          present: sql<number>`count(*) filter (where ${staffAttendance.status} = 'present')`.mapWith(Number),
          absent: sql<number>`count(*) filter (where ${staffAttendance.status} = 'absent')`.mapWith(Number),
          halfDay: sql<number>`count(*) filter (where ${staffAttendance.status} = 'half_day')`.mapWith(Number),
          leave: sql<number>`count(*) filter (where ${staffAttendance.status} = 'leave')`.mapWith(Number),
        })
        .from(staff)
        .innerJoin(users, eq(users.id, staff.userId))
        .leftJoin(staffAttendance, and(eq(staffAttendance.staffId, staff.id), gte(staffAttendance.date, from), lte(staffAttendance.date, to)))
        .where(eq(staff.status, 'active'))
        .groupBy(staff.id, users.name, staff.designation)
        .orderBy(asc(users.name));
      return {
        from,
        to,
        workingDays: working,
        staff: rows.map((r) => ({ ...r, unmarked: Math.max(0, working - r.present - r.absent - r.halfDay - r.leave), percent: working ? Math.round(((r.present + r.halfDay / 2) / working) * 1000) / 10 : null })),
      };
    });
  }
}
