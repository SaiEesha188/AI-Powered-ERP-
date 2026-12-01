import { type CreatePtmSlotsInput, createPtmSlotsSchema, dateQuerySchema, type GateCheckInInput, gateCheckInSchema, type PtmBookInput, ptmBookSchema } from '@erp/shared';
import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type { z } from 'zod';
import { AcademicsModule } from '../academics/academics.module.js';
import { RequireInstitute, RequirePermissions } from '../common/decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { TenantDb } from '../core/core.module.js';
import { FamilyService } from '../family/family.service.js';
import { GateService } from './gate.service.js';
import { PtmService } from './ptm.service.js';

@Controller('ptm')
export class PtmController {
  constructor(private readonly ptm: PtmService) {}

  @Get('events')
  @RequirePermissions('calendar.view')
  events() {
    return this.ptm.events();
  }

  @Get('events/:eventId')
  @RequirePermissions('calendar.view')
  event(@Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.ptm.event(eventId);
  }

  @Post('events/:eventId/slots')
  @RequirePermissions('calendar.manage')
  createSlots(@Param('eventId', ParseUUIDPipe) eventId: string, @Body(new ZodPipe(createPtmSlotsSchema)) body: CreatePtmSlotsInput) {
    return this.ptm.createSlots(eventId, body);
  }

  @Delete('events/:eventId/staff/:staffId/slots')
  @RequirePermissions('calendar.manage')
  clearSlots(@Param('eventId', ParseUUIDPipe) eventId: string, @Param('staffId', ParseUUIDPipe) staffId: string) {
    return this.ptm.clearSlots(eventId, staffId);
  }

  @Delete('slots/:slotId')
  @RequirePermissions('calendar.manage')
  @HttpCode(204)
  async deleteSlot(@Param('slotId', ParseUUIDPipe) slotId: string) {
    await this.ptm.deleteSlot(slotId);
  }
}

@Controller('me/ptm')
export class MyPtmController {
  constructor(private readonly ptm: PtmService) {}

  @Get()
  @RequireInstitute()
  mine() {
    return this.ptm.mine();
  }
}

@Controller('gate')
export class GateController {
  constructor(private readonly gate: GateService) {}

  @Get()
  @RequirePermissions('students.view')
  day(@Query(new ZodPipe(dateQuerySchema)) q: z.infer<typeof dateQuerySchema>) {
    return this.gate.day(q.date);
  }

  @Post()
  @RequirePermissions('students.view')
  checkIn(@Body(new ZodPipe(gateCheckInSchema)) body: GateCheckInInput) {
    return this.gate.checkIn(body);
  }

  @Post(':id/out')
  @RequirePermissions('students.view')
  checkOut(@Param('id', ParseUUIDPipe) id: string) {
    return this.gate.checkOut(id);
  }
}

@Controller('family/children/:studentId/ptm')
export class FamilyPtmController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly family: FamilyService,
    private readonly ptm: PtmService,
  ) {}

  @Get()
  @RequireInstitute()
  list(@Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.tenantDb.run(async (tx) => this.ptm.forChild(tx, await this.family.child(tx, studentId)));
  }

  @Post('slots/:slotId')
  @RequireInstitute()
  async book(@Param('studentId', ParseUUIDPipe) studentId: string, @Param('slotId', ParseUUIDPipe) slotId: string, @Body(new ZodPipe(ptmBookSchema)) body: PtmBookInput) {
    const child = await this.tenantDb.run((tx) => this.family.child(tx, studentId));
    return this.ptm.book(child, slotId, body);
  }

  @Delete('bookings/:bookingId')
  @RequireInstitute()
  @HttpCode(204)
  async cancel(@Param('studentId', ParseUUIDPipe) studentId: string, @Param('bookingId', ParseUUIDPipe) bookingId: string) {
    const child = await this.tenantDb.run((tx) => this.family.child(tx, studentId));
    await this.ptm.cancel(child, bookingId);
  }
}

@Module({ imports: [AcademicsModule], controllers: [PtmController, MyPtmController, GateController, FamilyPtmController], providers: [PtmService, GateService], exports: [GateService] })
export class CampusModule {}
