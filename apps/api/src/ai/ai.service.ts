import type Anthropic from '@anthropic-ai/sdk';
import { AppError, type AiAskInput, type AiCircularDraftInput } from '@erp/shared';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AttendanceService } from '../attendance/attendance.service.js';
import { addDays, loadInstitute, localDate } from '../common/institute.js';
import { currentContext } from '../common/request-context.js';
import { AuditService, TenantDb } from '../core/core.module.js';
import { CurriculumService } from '../curriculum/curriculum.service.js';
import { ExamsService } from '../exams/exams.service.js';
import { ReportCardsService } from '../exams/report-cards.service.js';
import { BillingService } from '../fees/billing.service.js';
import { DashboardsService } from '../reports/reports.module.js';
import { StudentsService } from '../students/students.service.js';
import { StaffLeaveService } from '../timetable/staff-leave.service.js';
import { TimetableService } from '../timetable/timetable.service.js';
import { AiClient } from './ai-client.js';

interface CopilotTool {
  def: Anthropic.Tool;
  /** The permission the caller needs; the tool is hidden from Claude without it. */
  needs: string;
  run: (input: Record<string, unknown>, ctx: { today: string }) => Promise<unknown>;
}

const MAX_RESULT_CHARS = 12_000;
const MAX_TOOL_CALLS = 8;

const remarksSchema = z.object({
  options: z.array(z.string().min(10).max(220)).min(3).max(3).describe('Three alternative remarks, each one or two sentences, in a warm but honest tone'),
});
const circularSchema = z.object({
  title: z.string().min(3).max(120),
  body: z.string().min(20).max(1500),
});

/** The school's AI assistant (BRD M19): answers office questions from live data, drafts remarks and circulars. */
@Injectable()
export class AiService {
  private readonly tools: CopilotTool[];

  constructor(
    private readonly ai: AiClient,
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly attendance: AttendanceService,
    private readonly billing: BillingService,
    private readonly leave: StaffLeaveService,
    private readonly timetable: TimetableService,
    private readonly curriculum: CurriculumService,
    private readonly dashboards: DashboardsService,
    private readonly students: StudentsService,
    private readonly exams: ExamsService,
    private readonly cards: ReportCardsService,
  ) {
    const dateArg: Anthropic.Tool.InputSchema = { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD; today when omitted' } }, required: [], additionalProperties: false };
    const noArgs: Anthropic.Tool.InputSchema = { type: 'object', properties: {}, required: [], additionalProperties: false };
    const tools: CopilotTool[] = [
      { def: { name: 'attendance_summary', description: 'Student attendance for one day: per section counts, which sections are not marked yet, overall percentage.', input_schema: dateArg }, needs: 'attendance.view', run: (i, c) => this.attendance.dailySummary((i.date as string) || c.today) },
      { def: { name: 'attendance_at_risk', description: 'Students below 75% attendance over the last 30 days.', input_schema: noArgs }, needs: 'attendance.view', run: (_i, c) => this.attendance.defaulters({ from: addDays(c.today, -30), to: c.today, threshold: 75 }) },
      { def: { name: 'fee_summary', description: 'Fees this academic year: billed, collected, outstanding, overdue, collection by month and by class.', input_schema: noArgs }, needs: 'fees.view', run: () => this.billing.summary() },
      { def: { name: 'fee_defaulters', description: 'Students with overdue fees, with the amount and oldest due date.', input_schema: noArgs }, needs: 'fees.view', run: () => this.billing.defaulters() },
      { def: { name: 'staff_attendance', description: 'Staff register for one day: who is present, absent, on leave.', input_schema: dateArg }, needs: 'staff_attendance.view', run: (i, c) => this.leave.attendance((i.date as string) || c.today) },
      { def: { name: 'leave_requests', description: 'Staff leave applications, optionally filtered by status.', input_schema: { type: 'object', properties: { status: { type: 'string', enum: ['pending', 'approved', 'rejected', 'cancelled'] } }, required: [], additionalProperties: false } }, needs: 'staff_attendance.view', run: (i) => this.leave.list({ status: i.status as string | undefined }) },
      { def: { name: 'cover_sheet', description: 'Absent teachers on a day, their periods, who covers each and which colleagues are free.', input_schema: dateArg }, needs: 'staff_attendance.view', run: (i, c) => this.timetable.coverSheet((i.date as string) || c.today) },
      { def: { name: 'syllabus_coverage', description: 'Syllabus coverage per section and subject, with units behind their target date.', input_schema: noArgs }, needs: 'curriculum.view', run: () => this.curriculum.overview() },
      { def: { name: 'office_checklist', description: "Today's office checklist: what is done and what is pending.", input_schema: noArgs }, needs: 'reports.view', run: () => this.dashboards.officeChecklist() },
      { def: { name: 'search_students', description: 'Find students by name or admission number; returns class, section and roll number.', input_schema: { type: 'object', properties: { q: { type: 'string', minLength: 1 } }, required: ['q'], additionalProperties: false } }, needs: 'students.view', run: (i) => this.students.list({ q: String(i.q).slice(0, 100), limit: 20, offset: 0 }) },
      { def: { name: 'exams', description: 'Exams this year with their status (draft, marks entry, locked, published) and dates.', input_schema: noArgs }, needs: 'exams.view', run: () => this.exams.list() },
    ];
    this.tools = tools.map((t) => ({ ...t, def: { ...t.def, strict: true } }));
  }

  status() {
    return { enabled: this.ai.enabled, model: this.ai.enabled ? this.ai.model : null };
  }

  /** A question about the school, answered from live data the caller is allowed to see. */
  async ask(input: AiAskInput) {
    const { permissions } = currentContext();
    const allowed = this.tools.filter((t) => permissions.has(t.needs));
    const { institute, today } = await this.tenantDb.run(async (tx) => {
      const institute = await loadInstitute(tx);
      return { institute, today: localDate(institute.timezone) };
    });
    const system = [
      `You are the office assistant for ${institute.name}, a school in India, answering staff questions inside the school's ERP.`,
      `Today is ${today}. Amounts are in rupees. Dates are YYYY-MM-DD; say them as "3 Dec".`,
      'Use the tools to look at live data before answering; never invent names or numbers. If the tools do not cover the question, say what you cannot see.',
      'Answer in plain language in at most a few short sentences or a short list. Give the figures that matter, not everything the tool returned. No preamble.',
    ].join(' ');
    const messages: Anthropic.MessageParam[] = [...input.history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: input.question }];
    const used: string[] = [];
    let calls = 0;
    let answer = '';
    while (true) {
      const response = await this.ai.message({ system, messages, tools: allowed.map((t) => t.def), effort: 'medium' });
      if (response.stop_reason === 'refusal') throw new AppError('conflict', 'The assistant declined this question');
      const text = response.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n').trim();
      const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (response.stop_reason !== 'tool_use' || !toolUses.length || calls >= MAX_TOOL_CALLS) {
        answer = text || 'I could not find an answer to that.';
        break;
      }
      messages.push({ role: 'assistant', content: response.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const call of toolUses) {
        calls += 1;
        const tool = allowed.find((t) => t.def.name === call.name);
        if (!tool) {
          results.push({ type: 'tool_result', tool_use_id: call.id, content: 'Tool not available', is_error: true });
          continue;
        }
        used.push(tool.def.name);
        try {
          const data = await tool.run((call.input ?? {}) as Record<string, unknown>, { today });
          let json = JSON.stringify(data);
          if (json.length > MAX_RESULT_CHARS) json = `${json.slice(0, MAX_RESULT_CHARS)}… (truncated)`;
          results.push({ type: 'tool_result', tool_use_id: call.id, content: json });
        } catch (e) {
          results.push({ type: 'tool_result', tool_use_id: call.id, content: (e as Error).message, is_error: true });
        }
      }
      messages.push({ role: 'user', content: results });
    }
    await this.tenantDb.run((tx) => this.audit.record(tx, { action: 'ai.ask', entity: 'institute', entityId: institute.id, after: { question: input.question.slice(0, 200), tools: used } }));
    return { answer, tools: [...new Set(used)] };
  }

  /** Three remark options for a report card, from its marks, rank and attendance (MK-05 AI remarks). */
  async suggestRemarks(cardId: string) {
    const card = await this.cards.get(cardId);
    const d = card.data;
    const facts = [
      `Student: ${card.studentName}, ${d.className} ${d.sectionName}. Exam: ${card.examName}.`,
      `Overall ${d.percent ?? '—'}% (grade ${d.grade ?? '—'}), rank ${d.rank ?? '—'} of ${d.sectionSize}, ${d.passed ? 'passed' : 'did not pass'}. Attendance ${d.attendancePercent ?? 'unknown'}%.`,
      'Subjects: ' + d.subjects.map((s) => `${s.subject} ${s.absent ? 'absent' : `${s.marks}/${s.maxMarks}`}${s.classAverage !== null ? ` (class average ${s.classAverage}%)` : ''}`).join('; '),
    ].join('\n');
    const result = await this.ai.parse(
      {
        system: 'You write report-card remarks for an Indian school as the class teacher. Each remark is one or two sentences, specific to the figures given, encouraging, honest about weak subjects, and names what to do next. Use the student\'s first name. Do not mention the rank number. No exclamation marks.',
        messages: [{ role: 'user', content: `${facts}\n\nWrite three different remarks.` }],
        effort: 'low',
      },
      remarksSchema,
    );
    return { options: result.options };
  }

  /** A circular title and body from a one-line brief. */
  async draftCircular(input: AiCircularDraftInput) {
    const institute = await this.tenantDb.run((tx) => loadInstitute(tx));
    const result = await this.ai.parse(
      {
        system: `You draft circulars for ${institute.name}, a school in India, to be sent to ${input.audience}. Write in clear, polite English a parent can read on WhatsApp: a short title and a body of two to five short paragraphs with the concrete details (dates, times, what to bring, whom to contact). Do not invent details that are not in the brief; leave a bracketed placeholder like [time] instead. Sign off as "The Principal" only if the brief says so; otherwise "School Office".`,
        messages: [{ role: 'user', content: input.brief }],
        effort: 'low',
      },
      circularSchema,
    );
    return result;
  }
}
