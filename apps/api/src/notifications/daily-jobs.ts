import { and, counters, type Db, eq, institutes, notificationEvents, sql, students, withTenant } from '@erp/db';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { localDate } from '../common/institute.js';
import { APP_DB, SYSTEM_DB } from '../core/core.module.js';

const RUN_AFTER = '07:30';

function localTime(timezone: string, at: Date) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(at);
}

/**
 * Once-a-day work per institute, run from the notification worker: birthday wishes to families
 * (BRD §12 "birthday messages"). The last run date is kept in the institute's counters so
 * several API processes do not repeat it.
 */
@Injectable()
export class DailyJobs {
  private readonly logger = new Logger('DailyJobs');

  constructor(
    @Inject(SYSTEM_DB) private readonly systemDb: Db,
    @Inject(APP_DB) private readonly appDb: Db,
  ) {}

  async run(now = new Date()) {
    const rows = await this.systemDb.select({ id: institutes.id, timezone: institutes.timezone }).from(institutes).where(eq(institutes.status, 'active'));
    let ran = 0;
    for (const inst of rows) {
      const today = localDate(inst.timezone, now);
      if (localTime(inst.timezone, now) < RUN_AFTER) continue;
      const stamp = Number(today.replace(/-/g, ''));
      // Claim the day: the update only succeeds for the first process to see the new date.
      const claimed = await this.systemDb
        .insert(counters)
        .values({ instituteId: inst.id, key: 'daily:birthdays', value: stamp })
        .onConflictDoUpdate({ target: [counters.instituteId, counters.key], set: { value: stamp }, setWhere: sql`${counters.value} < ${stamp}` })
        .returning({ value: counters.value });
      if (!claimed.length) continue;
      try {
        await this.birthdays(inst.id, today);
        ran += 1;
      } catch (e) {
        this.logger.error(`birthdays for ${inst.id} failed: ${(e as Error).message}`);
      }
    }
    return ran;
  }

  /** One event per student whose birthday is today; the handler finds the family. */
  private async birthdays(instituteId: string, today: string) {
    const month = Number(today.slice(5, 7));
    const day = Number(today.slice(8, 10));
    await withTenant(this.appDb, { instituteId, userId: '' }, async (tx) => {
      const rows = await tx
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.status, 'active'), sql`extract(month from ${students.dob}) = ${month}`, sql`extract(day from ${students.dob}) = ${day}`));
      if (!rows.length) return;
      await tx.insert(notificationEvents).values(rows.map((r) => ({ instituteId, actorId: null, type: 'student.birthday', payload: { studentId: r.id, date: today } })));
    });
  }
}
