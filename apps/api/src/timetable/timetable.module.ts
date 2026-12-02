import {
  type ApplyLeaveInput,
  applyLeaveSchema,
  type AssignSubstitutionInput,
  assignSubstitutionSchema,
  dateQuerySchema,
  type DecideLeaveInput,
  decideLeaveSchema,
  type LeaveTypesInput,
  leaveTypesSchema,
  listLeaveQuerySchema,
  type MarkStaffAttendanceInput,
  markStaffAttendanceSchema,
  type PeriodSlotsInput,
  periodSlotsSchema,
  type SetTimetableInput,
  setTimetableSchema,
  staffAttendanceReportQuerySchema,
} from '@erp/shared';
import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { AcademicsModule } from '../academics/academics.module.js';
import { RequireInstitute, RequirePermissions } from '../common/decorators.js';
import { exportTable } from '../common/export.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { TenantDb } from '../core/core.module.js';
import { FamilyService } from '../family/family.service.js';
import { StaffLeaveService } from './staff-leave.service.js';
import { SubstitutionsService } from './substitutions.service.js';
import { TimetableService } from './timetable.service.js';

type DateQuery = z.infer<typeof dateQuerySchema>;

@Controller('timetable')
export class TimetableController {
  constructor(
    private readonly timetable: TimetableService,
    private readonly substitutions: SubstitutionsService,
  ) {}

  @Get('slots')
  @RequirePermissions('academics.view')
  slots() {
    return this.timetable.slots();
  }

  @Put('slots')
  @RequirePermissions('academics.manage')
  setSlots(@Body(new ZodPipe(periodSlotsSchema)) body: PeriodSlotsInput) {
    return this.timetable.setSlots(body);
  }

  @Get('sections/:sectionId')
  @RequirePermissions('academics.view')
  section(@Param('sectionId', ParseUUIDPipe) sectionId: string) {
    return this.timetable.section(sectionId);
  }

  @Put('sections/:sectionId')
  @RequirePermissions('academics.manage')
  setSection(@Param('sectionId', ParseUUIDPipe) sectionId: string, @Body(new ZodPipe(setTimetableSchema)) body: SetTimetableInput) {
    return this.timetable.setSection(sectionId, body);
  }

  @Get('staff/:staffId')
  @RequirePermissions('academics.view')
  forStaff(@Param('staffId', ParseUUIDPipe) staffId: string, @Query(new ZodPipe(dateQuerySchema)) q: DateQuery) {
    return this.timetable.forStaff(staffId, q.date);
  }

  /** Who is absent today, which of their periods need cover, and who is free. */
  @Get('cover')
  @RequirePermissions('staff_attendance.view')
  cover(@Query(new ZodPipe(dateQuerySchema)) q: DateQuery) {
    return this.timetable.coverSheet(q.date);
  }

  @Post('substitutions')
  @RequirePermissions('leave.approve')
  assign(@Body(new ZodPipe(assignSubstitutionSchema)) body: AssignSubstitutionInput) {
    return this.substitutions.assign(body);
  }

  @Delete('substitutions/:id')
  @RequirePermissions('leave.approve')
  @HttpCode(204)
  async unassign(@Param('id', ParseUUIDPipe) id: string) {
    await this.substitutions.remove(id);
  }
}

@Controller('me')
export class MyTimetableController {
  constructor(
    private readonly timetable: TimetableService,
    private readonly leave: StaffLeaveService,
  ) {}

  @Get('timetable')
  @RequireInstitute()
  timetable_(@Query(new ZodPipe(dateQuerySchema)) q: DateQuery) {
    return this.timetable.mine(q.date);
  }

  @Get('leave')
  @RequireInstitute()
  leave_() {
    return this.leave.mine();
  }

  @Post('leave')
  @RequirePermissions('staff_attendance.manage')
  apply(@Body(new ZodPipe(applyLeaveSchema)) body: ApplyLeaveInput) {
    return this.leave.apply(body);
  }

  @Delete('leave/:id')
  @RequireInstitute()
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.leave.cancel(id);
  }
}

@Controller('staff-attendance')
export class StaffAttendanceController {
  constructor(private readonly leave: StaffLeaveService) {}

  @Get()
  @RequirePermissions('staff_attendance.view')
  day(@Query(new ZodPipe(dateQuerySchema)) q: DateQuery) {
    return this.leave.attendance(q.date);
  }

  @Put()
  @RequirePermissions('staff_attendance.view', 'staff_attendance.manage')
  mark(@Body(new ZodPipe(markStaffAttendanceSchema)) body: MarkStaffAttendanceInput) {
    return this.leave.mark(body);
  }

  @Get('report')
  @RequirePermissions('staff_attendance.view')
  async report(@Query(new ZodPipe(staffAttendanceReportQuerySchema)) q: z.infer<typeof staffAttendanceReportQuerySchema>, @Res({ passthrough: true }) res: Response) {
    const report = await this.leave.report(q.from, q.to);
    if (q.format === 'json') return report;
    return exportTable(res, q.format, `staff-attendance-${q.from}-to-${q.to}`, [
      { header: 'Name', value: (r) => r.name },
      { header: 'Designation', value: (r) => r.designation },
      { header: 'Present', value: (r) => r.present },
      { header: 'Half day', value: (r) => r.halfDay },
      { header: 'Absent', value: (r) => r.absent },
      { header: 'Leave', value: (r) => r.leave },
      { header: 'Not marked', value: (r) => r.unmarked },
      { header: 'Attendance %', value: (r) => r.percent ?? '' },
    ], report.staff);
  }
}

@Controller('leave')
export class LeaveController {
  constructor(private readonly leave: StaffLeaveService) {}

  @Get('types')
  @RequireInstitute()
  types() {
    return this.leave.leaveTypes();
  }

  @Put('types')
  @RequirePermissions('institute.settings.manage')
  setTypes(@Body(new ZodPipe(leaveTypesSchema)) body: LeaveTypesInput) {
    return this.leave.setLeaveTypes(body);
  }

  @Get('requests')
  @RequirePermissions('staff_attendance.view')
  list(@Query(new ZodPipe(listLeaveQuerySchema)) q: z.infer<typeof listLeaveQuerySchema>) {
    return this.leave.list(q);
  }

  @Post('requests/:id/approve')
  @RequirePermissions('leave.approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decideLeaveSchema)) body: DecideLeaveInput) {
    return this.leave.decide(id, true, body.note);
  }

  @Post('requests/:id/reject')
  @RequirePermissions('leave.approve')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decideLeaveSchema)) body: DecideLeaveInput) {
    return this.leave.decide(id, false, body.note);
  }
}

@Controller('family/children/:studentId')
export class FamilyTimetableController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly family: FamilyService,
    private readonly timetable: TimetableService,
  ) {}

  @Get('timetable')
  @RequireInstitute()
  timetable_(@Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.tenantDb.run(async (tx) => {
      const child = await this.family.child(tx, studentId);
      return this.timetable.forSection(tx, child.sectionId);
    });
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [TimetableController, MyTimetableController, StaffAttendanceController, LeaveController, FamilyTimetableController],
  providers: [TimetableService, StaffLeaveService, SubstitutionsService],
  exports: [TimetableService, StaffLeaveService],
})
export class TimetableModule {}
