import { and, desc, eq, gateEntries, gte, isNull, lt, sql, students, type Tx, users } from '@erp/db';
import { AppError, type GateCheckInInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { loadInstitute, localDate, zonedTimeToUtc } from '../common/institute.js';
import { currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';

const columns = {
  id: gateEntries.id,
  kind: gateEntries.kind,
  name: gateEntries.name,
  phone: gateEntries.phone,
  purpose: gateEntries.purpose,
  toMeet: gateEntries.toMeet,
  studentId: gateEntries.studentId,
  studentName: students.name,
  badgeNo: gateEntries.badgeNo,
  inAt: gateEntries.inAt,
  outAt: gateEntries.outAt,
  note: gateEntries.note,
  loggedBy: users.name,
};

/** The gate register: visitors, early pickups (which message the family) and late arrivals. */
@Injectable()
export class GateService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  day(date?: string) {
    return this.tenantDb.run(async (tx) => {
      const institute = await loadInstitute(tx);
      const day = date ?? localDate(institute.timezone);
      const from = zonedTimeToUtc(day, '00:00', institute.timezone);
      const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
      const rows = await this.rows(tx, and(gte(gateEntries.inAt, from), lt(gateEntries.inAt, to)));
      return { date: day, inside: rows.filter((r) => !r.outAt).length, entries: rows };
    });
  }

  private rows(tx: Tx, where: ReturnType<typeof and>) {
    return tx.select(columns).from(gateEntries).leftJoin(students, eq(students.id, gateEntries.studentId)).leftJoin(users, eq(users.id, gateEntries.loggedBy)).where(where).orderBy(desc(gateEntries.inAt));
  }

  checkIn(input: GateCheckInInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId, userId } = currentTenant();
      if (input.kind !== 'visitor' && !input.studentId) throw new AppError('invalid', 'Choose the student for a pickup or late arrival');
      if (input.studentId) {
        const [s] = await tx.select({ id: students.id }).from(students).where(and(eq(students.id, input.studentId), eq(students.status, 'active')));
        if (!s) throw new AppError('invalid', 'Unknown student');
      }
      const [row] = await tx
        .insert(gateEntries)
        .values({ instituteId, kind: input.kind, name: input.name, phone: input.phone, purpose: input.purpose, toMeet: input.toMeet, studentId: input.studentId, badgeNo: input.badgeNo, note: input.note, loggedBy: userId, outAt: input.kind === 'late_arrival' ? new Date() : null })
        .returning({ id: gateEntries.id });
      await this.audit.record(tx, { action: 'gate.in', entity: 'gate_entry', entityId: row!.id, after: input });
      if (input.kind === 'early_pickup') await this.notifications.emit(tx, 'student.pickup', { entryId: row!.id });
      const [entry] = await this.rows(tx, eq(gateEntries.id, row!.id));
      return entry!;
    });
  }

  checkOut(id: string) {
    return this.tenantDb.run(async (tx) => {
      const [row] = await tx.select({ id: gateEntries.id, outAt: gateEntries.outAt }).from(gateEntries).where(eq(gateEntries.id, id));
      if (!row) throw new AppError('not_found', 'Entry not found');
      if (!row.outAt) await tx.update(gateEntries).set({ outAt: new Date() }).where(eq(gateEntries.id, id));
      await this.audit.record(tx, { action: 'gate.out', entity: 'gate_entry', entityId: id });
      const [entry] = await this.rows(tx, eq(gateEntries.id, id));
      return entry!;
    });
  }

  /** People still inside, for the office checklist. */
  async insideNow(tx: Tx) {
    const [row] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(gateEntries).where(and(isNull(gateEntries.outAt), eq(gateEntries.kind, 'visitor')));
    return row?.n ?? 0;
  }
}
