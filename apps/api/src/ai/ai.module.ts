import { type AiAskInput, aiAskSchema, type AiCircularDraftInput, aiCircularDraftSchema } from '@erp/shared';
import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { RequireInstitute, RequirePermissions } from '../common/decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurriculumModule } from '../curriculum/curriculum.module.js';
import { ExamsModule } from '../exams/exams.module.js';
import { FeesModule } from '../fees/fees.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { StudentsModule } from '../students/students.module.js';
import { TimetableModule } from '../timetable/timetable.module.js';
import { AiClient } from './ai-client.js';
import { AiService } from './ai.service.js';

@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status')
  @RequireInstitute()
  status() {
    return this.ai.status();
  }

  @Post('ask')
  @RequirePermissions('reports.view')
  ask(@Body(new ZodPipe(aiAskSchema)) body: AiAskInput) {
    return this.ai.ask(body);
  }

  @Post('remarks/:cardId')
  @RequirePermissions('report_cards.view')
  remarks(@Param('cardId', ParseUUIDPipe) cardId: string) {
    return this.ai.suggestRemarks(cardId);
  }

  @Post('circular-draft')
  @RequirePermissions('comms.send')
  circular(@Body(new ZodPipe(aiCircularDraftSchema)) body: AiCircularDraftInput) {
    return this.ai.draftCircular(body);
  }
}

@Module({
  imports: [AttendanceModule, FeesModule, TimetableModule, CurriculumModule, ReportsModule, StudentsModule, ExamsModule],
  controllers: [AiController],
  providers: [AiClient, AiService],
})
export class AiModule {}
