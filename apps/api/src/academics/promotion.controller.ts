import { type PromoteInput, promoteSchema } from '@erp/shared';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PromotionService } from './promotion.service.js';

@Controller('academic-years')
export class PromotionController {
  constructor(private readonly promotion: PromotionService) {}

  /** What promotion into this year would do, section by section. */
  @Get(':id/promotion-plan')
  @RequirePermissions('academics.manage', 'students.manage')
  plan(@Param('id', ParseUUIDPipe) id: string) {
    return this.promotion.plan(id);
  }

  @Post(':id/promote')
  @RequirePermissions('academics.manage', 'students.manage')
  promote(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(promoteSchema)) body: PromoteInput) {
    return this.promotion.promote(id, body);
  }
}
