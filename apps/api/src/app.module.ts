import { type INestApplication, Module } from '@nestjs/common';
import helmet from 'helmet';
import { APP_FILTER } from '@nestjs/core';
import { AcademicsModule } from './academics/academics.module.js';
import { AiModule } from './ai/ai.module.js';
import { AttendanceModule } from './attendance/attendance.module.js';
import { AuditModule } from './audit/audit.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { CalendarModule } from './calendar/calendar.module.js';
import { CampusModule } from './campus/campus.module.js';
import { CircularsModule } from './circulars/circulars.module.js';
import { ErrorFilter } from './common/error.filter.js';
import { createRateLimiter } from './common/rate-limit.js';
import { requestContextMiddleware } from './common/request-context.js';
import { CONFIG, type Config } from './config.js';
import { CoreModule } from './core/core.module.js';
import { CurriculumModule } from './curriculum/curriculum.module.js';
import { ExamsModule } from './exams/exams.module.js';
import { FamilyModule } from './family/family.module.js';
import { FeesModule } from './fees/fees.module.js';
import { FilesModule } from './files/files.js';
import { HealthController } from './health.controller.js';
import { HomeworkModule } from './homework/homework.module.js';
import { InstituteModule } from './institute/institute.module.js';
import { MaterialsModule } from './materials/materials.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { RolesModule } from './roles/roles.module.js';
import { StaffModule } from './staff/staff.module.js';
import { StudentsModule } from './students/students.module.js';
import { TimetableModule } from './timetable/timetable.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [CoreModule, AuthModule, PlatformModule, InstituteModule, RolesModule, UsersModule, CalendarModule, AuditModule, StaffModule, AcademicsModule, FamilyModule, StudentsModule, AttendanceModule, NotificationsModule, FilesModule, HomeworkModule, MaterialsModule, CircularsModule, ReportsModule, ExamsModule, TimetableModule, CurriculumModule, FeesModule, CampusModule, AiModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: ErrorFilter }],
})
export class AppModule {}

/** Shared by main.ts and the tests so both run the same HTTP pipeline. */
export function configureApp(app: INestApplication) {
  const config = app.get<Config>(CONFIG);
  const http = app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void };
  if (config.TRUST_PROXY) http.set('trust proxy', 1);
  // The API serves JSON and files only; a strict CSP would only matter for HTML, which the web app sets itself.
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(createRateLimiter({ limit: config.RATE_LIMIT_PER_MINUTE, windowMs: 60_000, skip: (req) => req.path === '/health' || req.path === '/ready' }));
  app.use('/auth', createRateLimiter({ limit: config.AUTH_RATE_LIMIT_PER_MINUTE, windowMs: 60_000 }));
  app.use(requestContextMiddleware);
  app.enableShutdownHooks();
  return app;
}
