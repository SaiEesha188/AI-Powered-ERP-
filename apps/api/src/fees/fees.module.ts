import {
  type AssignFeesInput,
  assignFeesSchema,
  type ConcessionInput,
  concessionSchema,
  defaultersQuery2Schema,
  type FeeHeadsInput,
  feeHeadsSchema,
  type FeeRemindersInput,
  feeRemindersSchema,
  type FeeStructureInput,
  feeStructureSchema,
  type ListInvoicesQuery,
  listInvoicesQuerySchema,
  type RecordPaymentInput,
  recordPaymentSchema,
  type UpdateFeeStructureInput,
  updateFeeStructureSchema,
} from '@erp/shared';
import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { RequireInstitute, RequirePermissions } from '../common/decorators.js';
import { exportTable } from '../common/export.js';
import { receiptPdf, sendPdf } from '../common/pdf.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { TenantDb } from '../core/core.module.js';
import { FamilyService } from '../family/family.service.js';
import { BillingService } from './billing.service.js';
import { FeesService } from './fees.service.js';

@Controller('fees')
export class FeesController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly fees: FeesService,
    private readonly billing: BillingService,
  ) {}

  @Get('heads')
  @RequirePermissions('fees.view')
  heads() {
    return this.fees.heads();
  }

  @Put('heads')
  @RequirePermissions('fees.manage')
  setHeads(@Body(new ZodPipe(feeHeadsSchema)) body: FeeHeadsInput) {
    return this.fees.setHeads(body);
  }

  @Get('structures')
  @RequirePermissions('fees.view')
  structures() {
    return this.fees.structures();
  }

  @Post('structures')
  @RequirePermissions('fees.manage')
  createStructure(@Body(new ZodPipe(feeStructureSchema)) body: FeeStructureInput) {
    return this.fees.createStructure(body);
  }

  @Put('structures/:id')
  @RequirePermissions('fees.manage')
  updateStructure(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateFeeStructureSchema)) body: UpdateFeeStructureInput) {
    return this.fees.updateStructure(id, body);
  }

  @Delete('structures/:id')
  @RequirePermissions('fees.manage')
  @HttpCode(204)
  async deleteStructure(@Param('id', ParseUUIDPipe) id: string) {
    await this.fees.deleteStructure(id);
  }

  @Post('structures/:id/assign')
  @RequirePermissions('fees.manage')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(assignFeesSchema)) body: AssignFeesInput) {
    return this.fees.assign(id, body);
  }

  @Put('students/:studentId/concession')
  @RequirePermissions('fees.manage')
  concession(@Param('studentId', ParseUUIDPipe) studentId: string, @Body(new ZodPipe(concessionSchema)) body: ConcessionInput) {
    return this.fees.setConcession(studentId, body);
  }

  @Get('summary')
  @RequirePermissions('fees.view')
  summary() {
    return this.billing.summary();
  }

  @Get('invoices')
  @RequirePermissions('fees.view')
  invoices(@Query(new ZodPipe(listInvoicesQuerySchema)) q: ListInvoicesQuery) {
    return this.billing.list(q);
  }

  @Get('invoices/:id')
  @RequirePermissions('fees.view')
  invoice(@Param('id', ParseUUIDPipe) id: string) {
    return this.billing.get(id);
  }

  @Post('invoices/:id/payments')
  @RequirePermissions('fees.collect')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(recordPaymentSchema)) body: RecordPaymentInput) {
    return this.billing.recordPayment(id, body);
  }

  @Post('invoices/:id/cancel')
  @RequirePermissions('fees.manage')
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.billing.cancel(id);
  }

  @Get('receipts/:paymentId')
  @RequirePermissions('fees.view')
  receipt(@Param('paymentId', ParseUUIDPipe) paymentId: string) {
    return this.tenantDb.run((tx) => this.billing.receipt(tx, paymentId));
  }

  @Get('receipts/:paymentId/pdf')
  @RequirePermissions('fees.view')
  async receiptPdf(@Param('paymentId', ParseUUIDPipe) paymentId: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.tenantDb.run((tx) => this.billing.receipt(tx, paymentId));
    return sendPdf(res, `${r.receiptNo}.pdf`, await receiptPdf(r));
  }

  @Get('defaulters')
  @RequirePermissions('fees.view')
  async defaulters(@Query(new ZodPipe(defaultersQuery2Schema)) q: z.infer<typeof defaultersQuery2Schema>, @Res({ passthrough: true }) res: Response) {
    const rows = await this.billing.defaulters(q.sectionId);
    return exportTable(res, q.format, 'fee-defaulters', [
      { header: 'Student', value: (r) => r.name },
      { header: 'Admission no.', value: (r) => r.admissionNo },
      { header: 'Class', value: (r) => (r.className ? `${r.className} ${r.sectionName ?? ''}`.trim() : '') },
      { header: 'Guardian phone', value: (r) => r.guardianPhone ?? '' },
      { header: 'Overdue (Rs)', value: (r) => r.overdue },
      { header: 'Invoices', value: (r) => r.invoices },
      { header: 'Oldest due', value: (r) => r.oldestDue },
    ], rows);
  }

  @Post('reminders')
  @RequirePermissions('fees.manage')
  remind(@Body(new ZodPipe(feeRemindersSchema)) body: FeeRemindersInput) {
    return this.billing.remind(body);
  }
}

@Controller('family/children/:studentId/fees')
export class FamilyFeesController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly family: FamilyService,
    private readonly billing: BillingService,
  ) {}

  @Get()
  @RequireInstitute()
  fees(@Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.tenantDb.run(async (tx) => {
      await this.family.child(tx, studentId);
      return this.billing.forChild(tx, studentId);
    });
  }

  @Get('receipts/:paymentId')
  @RequireInstitute()
  receipt(@Param('studentId', ParseUUIDPipe) studentId: string, @Param('paymentId', ParseUUIDPipe) paymentId: string) {
    return this.tenantDb.run(async (tx) => {
      await this.family.child(tx, studentId);
      return this.billing.receipt(tx, paymentId, studentId);
    });
  }

  @Get('receipts/:paymentId/pdf')
  @RequireInstitute()
  async receiptPdf(@Param('studentId', ParseUUIDPipe) studentId: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.tenantDb.run(async (tx) => {
      await this.family.child(tx, studentId);
      return this.billing.receipt(tx, paymentId, studentId);
    });
    return sendPdf(res, `${r.receiptNo}.pdf`, await receiptPdf(r));
  }
}

@Module({ controllers: [FeesController, FamilyFeesController], providers: [FeesService, BillingService],
  exports: [BillingService, FeesService] })
export class FeesModule {}
