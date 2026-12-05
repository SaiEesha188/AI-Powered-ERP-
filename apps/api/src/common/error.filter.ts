import { AppError, type AppErrorKind } from '@erp/shared';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';

const STATUS: Record<AppErrorKind, number> = {
  invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
};

// Postgres error codes that are caused by the request rather than by a bug.
const PG_ERRORS: Record<string, { status: number; message: string }> = {
  '23505': { status: 409, message: 'A record with these values already exists' },
  '23503': { status: 409, message: 'A related record is missing or still in use' },
  '23514': { status: 400, message: 'The values break a validation rule' },
  '22P02': { status: 400, message: 'Malformed identifier' },
  // Raised when a write fails an RLS WITH CHECK, i.e. targets another institute.
  '42501': { status: 403, message: 'Not allowed' },
};

// Duplicates people actually run into, said in their words instead of "a record already exists".
const UNIQUE_MESSAGES: Record<string, string> = {
  staff_institute_user: 'This mobile number is already on the staff list',
  staff_institute_code: 'Another staff member already has this employee code',
  students_institute_admission_no: 'Another student already has this admission number',
  enrollments_section_roll: 'Another student in this section already has this roll number',
  enrollments_student_year: 'This student is already enrolled this year',
  classes_institute_name: 'A class with this name already exists',
  subjects_institute_code: 'A subject with this code already exists',
  sections_class_year_name: 'This class already has a section with this name',
  academic_years_institute_name: 'An academic year with this name already exists',
  class_subjects_class_subject: 'This subject is already part of the class',
  teacher_assignments_unique: 'This teacher already teaches this subject in the section',
  fee_heads_institute_name: 'A fee head with this name already exists',
  fee_structures_year_class: 'This class already has a fee structure for the year',
  exam_papers_exam_class_subject: 'This exam already has a paper for that class and subject',
  assessment_types_institute_name: 'An assessment type with this name already exists',
  leave_types_institute_code: 'A leave type with this code already exists',
  period_slots_institute_seq: 'A period with this number already exists',
  timetable_entries_section_day_slot: 'This section already has a class in that period',
  timetable_entries_staff_day_slot: 'This teacher is already teaching another section in that period',
  ptm_slots_staff_start: 'This teacher already has a slot at that time',
  ptm_bookings_slot_student: 'This slot is already booked for the child',
  roles_institute_code: 'A role with this code already exists',
};

function pgConstraint(err: unknown): string | undefined {
  for (let e: any = err; e; e = e.cause) {
    if (typeof e.constraint === 'string') return e.constraint;
  }
  return undefined;
}

function pgCode(err: unknown): string | undefined {
  for (let e: any = err; e; e = e.cause) {
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
  }
  return undefined;
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    if (err instanceof HttpException) {
      const body = err.getResponse();
      res.status(err.getStatus()).json(typeof body === 'string' ? { message: body } : body);
      return;
    }
    if (err instanceof AppError) {
      res.status(STATUS[err.kind]).json({ message: err.message });
      return;
    }
    const code = pgCode(err);
    const mapped = PG_ERRORS[code ?? ''];
    if (mapped) {
      const friendly = code === '23505' ? UNIQUE_MESSAGES[pgConstraint(err) ?? ''] : undefined;
      res.status(mapped.status).json({ message: friendly ?? mapped.message });
      return;
    }
    this.logger.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    res.status(500).json({ message: 'Internal server error' });
  }
}
