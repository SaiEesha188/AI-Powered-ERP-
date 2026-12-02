import { type Db, sql } from '@erp/db';
import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from './common/decorators.js';
import { SYSTEM_DB } from './core/core.module.js';

@Controller()
export class HealthController {
  constructor(@Inject(SYSTEM_DB) private readonly db: Db) {}

  /** Liveness: the process is up. */
  @Public()
  @Get('health')
  check() {
    return { status: 'ok' };
  }

  /** Readiness: the database answers; load balancers route traffic only when this is 200. */
  @Public()
  @Get('ready')
  async ready() {
    await this.db.execute(sql`select 1`);
    return { status: 'ready' };
  }
}
