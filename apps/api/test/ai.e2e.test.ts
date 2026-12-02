// The AI assistant (M19) against a scripted Claude: the office copilot's tool loop, permission
// scoping of tools, report-card remarks and circular drafts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, FakeAi, type TestApp } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let admin: ReturnType<TestApp['as']>;
let accountant: ReturnType<TestApp['as']>;
let cardId: string;

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  admin = school.admin;
  accountant = t.as((await t.addMember(school.adminToken, school.instituteId, ['accountant'])).token, school.instituteId);
  // A published report card to write remarks for.
  const maths = (await admin.post('/subjects', { name: 'Mathematics', code: 'MATH' }).expect(201)).body.id;
  await admin.put(`/classes/${school.classId}/subjects`, { subjects: [{ subjectId: maths }] }).expect(200);
  const riya = await t.admitStudent(admin, { name: 'Riya Sharma', sectionId: school.sectionA, rollNo: 1 });
  const type = (await admin.get('/exams/assessment-types').expect(200)).body[0].id;
  const exam = (await admin.post('/exams', { name: 'Unit Test', assessmentTypeId: type, startDate: '2026-10-01', endDate: '2026-10-02', classIds: [school.classId] }).expect(201)).body;
  const detail = (await admin.get(`/exams/${exam.id}`).expect(200)).body;
  await admin.patch(`/exams/papers/${detail.papers[0].id}`, { date: '2026-10-01' }).expect(200);
  await admin.post(`/exams/${exam.id}/schedule`);
  const principal = t.as((await t.addMember(school.adminToken, school.instituteId, ['principal'])).token, school.instituteId);
  await principal.put(`/exams/papers/${detail.papers[0].id}/marks`, { sectionId: school.sectionA, entries: [{ studentId: riya.id, marks: 72 }] }).expect(200);
  await principal.post(`/exams/${exam.id}/sections/${school.sectionA}/lock`);
  const generated = await admin.post(`/exams/${exam.id}/report-cards/generate`);
  expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
  cardId = (await admin.get(`/exams/${exam.id}/report-cards`).expect(200)).body[0].id;
});
afterAll(() => t.close());

describe('office copilot', () => {
  it('reports whether the assistant is on', async () => {
    const res = await admin.get('/ai/status').expect(200);
    expect(res.body).toEqual({ enabled: true, model: 'fake' });
  });

  it('answers from live data through tools, and only offers tools the caller may use', async () => {
    t.ai.queue.push(FakeAi.turn([{ type: 'tool_use', id: 'call_1', name: 'fee_summary', input: {} } as never], 'tool_use'), FakeAi.turn([{ type: 'text', text: 'Nothing is billed yet this year.', citations: null } as never]));
    const res = await admin.post('/ai/ask', { question: 'How are fee collections going?' }).expect(201);
    expect(res.body).toEqual({ answer: 'Nothing is billed yet this year.', tools: ['fee_summary'] });
    // The tool result went back to the model as JSON from the billing service.
    const second = t.ai.requests[1]!;
    const result = (second.messages.at(-1)!.content as { type: string; content: string }[])[0]!;
    expect(result.type).toBe('tool_result');
    expect(JSON.parse(result.content).totals).toMatchObject({ billed: 0, collected: 0 });
    expect(t.ai.requests[0]!.tools!.map((x) => x.name)).toContain('fee_summary');
    expect(t.ai.requests[0]!.system).toContain('School ');
  });

  it('hides tools the caller lacks permission for and refuses unknown tool calls safely', async () => {
    t.ai.queue.push(FakeAi.turn([{ type: 'tool_use', id: 'call_2', name: 'staff_attendance', input: {} } as never], 'tool_use'), FakeAi.turn([{ type: 'text', text: 'I cannot see staff attendance.', citations: null } as never]));
    const res = await accountant.post('/ai/ask', { question: 'Who is absent today?' }).expect(201);
    expect(res.body.tools).toEqual([]);
    const offered = t.ai.requests.at(-2)!.tools!.map((x) => x.name);
    expect(offered).toContain('fee_summary');
    expect(offered).not.toContain('staff_attendance');
    const result = (t.ai.requests.at(-1)!.messages.at(-1)!.content as { is_error?: boolean }[])[0]!;
    expect(result.is_error).toBe(true);
  });
});

describe('drafts', () => {
  it('suggests three remarks from the report card', async () => {
    t.ai.queue.push({ options: ['Riya has made a confident start in Mathematics.', 'Riya works steadily; regular practice will lift her further.', 'A good effort from Riya this term; keep reading daily.'] });
    const res = await admin.post(`/ai/remarks/${cardId}`).expect(201);
    expect(res.body.options).toHaveLength(3);
    const prompt = t.ai.requests.at(-1)!.messages[0]!.content as string;
    expect(prompt).toContain('Riya Sharma');
    expect(prompt).toContain('Mathematics 72/100');
  });

  it('drafts a circular from a brief', async () => {
    t.ai.queue.push({ title: 'Science centre visit on 12 December', body: 'Dear parents, ...' });
    const res = await admin.post('/ai/circular-draft', { brief: 'Class 8 trip to the science centre on 12 Dec, bus at 8:30, bring consent form' }).expect(201);
    expect(res.body.title).toContain('Science centre');
    expect(t.ai.requests.at(-1)!.system).toContain('parents');
  });
});
