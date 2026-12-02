import { type SetSyllabusInput, setSyllabusSchema, type SyllabusProgressInput, syllabusProgressSchema } from '@erp/shared';
import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { AcademicsModule } from '../academics/academics.module.js';
import { RequireInstitute, RequirePermissions } from '../common/decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { TenantDb } from '../core/core.module.js';
import { FamilyService } from '../family/family.service.js';
import { CurriculumService } from './curriculum.service.js';

@Controller('curriculum')
export class CurriculumController {
  constructor(private readonly curriculum: CurriculumService) {}

  @Get('overview')
  @RequirePermissions('curriculum.view')
  overview() {
    return this.curriculum.overview();
  }

  @Get('classes/:classId/subjects/:subjectId')
  @RequirePermissions('curriculum.view')
  plan(@Param('classId', ParseUUIDPipe) classId: string, @Param('subjectId', ParseUUIDPipe) subjectId: string) {
    return this.curriculum.plan(classId, subjectId);
  }

  /** Who may edit is decided in the service: the subject's teachers or the office. */
  @Put('classes/:classId/subjects/:subjectId')
  @RequirePermissions('curriculum.view')
  setPlan(@Param('classId', ParseUUIDPipe) classId: string, @Param('subjectId', ParseUUIDPipe) subjectId: string, @Body(new ZodPipe(setSyllabusSchema)) body: SetSyllabusInput) {
    return this.curriculum.setPlan(classId, subjectId, body);
  }

  @Get('sections/:sectionId')
  @RequirePermissions('curriculum.view')
  section(@Param('sectionId', ParseUUIDPipe) sectionId: string) {
    return this.curriculum.section(sectionId);
  }

  @Put('sections/:sectionId/units/:unitId')
  @RequirePermissions('curriculum.view')
  progress(@Param('sectionId', ParseUUIDPipe) sectionId: string, @Param('unitId', ParseUUIDPipe) unitId: string, @Body(new ZodPipe(syllabusProgressSchema)) body: SyllabusProgressInput) {
    return this.curriculum.setProgress(sectionId, unitId, body);
  }
}

@Controller('family/children/:studentId')
export class FamilySyllabusController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly family: FamilyService,
    private readonly curriculum: CurriculumService,
  ) {}

  @Get('syllabus')
  @RequireInstitute()
  syllabus(@Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.tenantDb.run(async (tx) => {
      const child = await this.family.child(tx, studentId);
      return this.curriculum.forChild(tx, child.sectionId);
    });
  }
}

@Module({ imports: [AcademicsModule], controllers: [CurriculumController, FamilySyllabusController], providers: [CurriculumService],
  exports: [CurriculumService] })
export class CurriculumModule {}
