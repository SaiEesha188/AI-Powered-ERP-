import { and, eq, staff, substitutions, timetableEntries, users } from '@erp/db';
import { AppError, type AssignSubstitutionInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { isoWeekday } from '../common/institute.js';
import { currentTenant } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { DAY_NAMES, TimetableService } from './timetable.service.js';

/** Covering an absent teacher's period with a free colleague for one day. */
@Injectable()
export class SubstitutionsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly timetable: TimetableService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  assign(input: AssignSubstitutionInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId, userId } = currentTenant();
      const [entry] = await this.timetable.entriesById(tx, [input.timetableEntryId]);
      if (!entry) throw new AppError('not_found', 'Period not found');
      if (!entry.staffId) throw new AppError('invalid', 'That period has no teacher to replace');
      if (entry.dayOfWeek !== isoWeekday(input.date)) throw new AppError('invalid', `That period is on ${DAY_NAMES[entry.dayOfWeek]}, not on ${input.date}`);
      if (input.substituteStaffId === entry.staffId) throw new AppError('invalid', 'The substitute is the absent teacher');
      const [sub] = await tx.select({ id: staff.id, name: users.name }).from(staff).innerJoin(users, eq(users.id, staff.userId)).where(and(eq(staff.id, input.substituteStaffId), eq(staff.status, 'active')));
      if (!sub) throw new AppError('invalid', 'Unknown or inactive staff member');
      const [busy] = await tx
        .select({ id: timetableEntries.id })
        .from(timetableEntries)
        .where(and(eq(timetableEntries.staffId, sub.id), eq(timetableEntries.dayOfWeek, entry.dayOfWeek), eq(timetableEntries.slotId, entry.slotId)))
        .limit(1);
      if (busy) throw new AppError('conflict', `${sub.name} teaches another section in ${entry.slotLabel}`);
      const [double] = await tx
        .select({ id: substitutions.id })
        .from(substitutions)
        .innerJoin(timetableEntries, eq(timetableEntries.id, substitutions.timetableEntryId))
        .where(and(eq(substitutions.date, input.date), eq(substitutions.substituteStaffId, sub.id), eq(timetableEntries.slotId, entry.slotId)))
        .limit(1);
      if (double) throw new AppError('conflict', `${sub.name} already covers another period in ${entry.slotLabel} that day`);
      const [row] = await tx
        .insert(substitutions)
        .values({ instituteId, date: input.date, timetableEntryId: entry.id, absentStaffId: entry.staffId, substituteStaffId: sub.id, note: input.note, createdBy: userId })
        .onConflictDoUpdate({ target: [substitutions.timetableEntryId, substitutions.date], set: { substituteStaffId: sub.id, note: input.note, createdBy: userId, updatedAt: new Date() } })
        .returning({ id: substitutions.id });
      await this.audit.record(tx, { action: 'substitution.assign', entity: 'substitution', entityId: row!.id, after: { ...input, absentStaffId: entry.staffId } });
      await this.notifications.emit(tx, 'substitution.assigned', { substitutionId: row!.id });
      return { id: row!.id, date: input.date, entryId: entry.id, substitute: { id: sub.id, name: sub.name } };
    });
  }

  remove(id: string) {
    return this.tenantDb.run(async (tx) => {
      const [row] = await tx.select({ id: substitutions.id }).from(substitutions).where(eq(substitutions.id, id));
      if (!row) throw new AppError('not_found', 'Substitution not found');
      await tx.delete(substitutions).where(eq(substitutions.id, id));
      await this.audit.record(tx, { action: 'substitution.remove', entity: 'substitution', entityId: id });
    });
  }
}
