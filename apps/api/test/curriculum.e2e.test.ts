// Curriculum and syllabus tracking (M10): a subject teacher plans units, marks progress per
// section, and the office sees coverage.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../src/common/institute.js';
import { createTestApp, type TestApp, uniquePhone } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let admin: ReturnType<TestApp['as']>;
let maths: string;
let science: string;
let mathsTeacher: ReturnType<TestApp['as']>;
let scienceTeacher: ReturnType<TestApp['as']>;
let parent: ReturnType<TestApp['as']>;
let studentId: string;
let unitIds: string[];

const today = localDate('Asia/Kolkata');

async function staffMember(name: string) {
  const phone = uniquePhone();
  const res = await school.admin.post('/staff', { name, phone, designation: 'TGT', roles: ['teacher'] }).expect(201);
  return { id: res.body.id as string, api: t.as((await t.login(phone)).accessToken, school.instituteId) };
}

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  admin = school.admin;
  maths = (await admin.post('/subjects', { name: 'Mathematics', code: 'MATH' }).expect(201)).body.id;
  science = (await admin.post('/subjects', { name: 'Science', code: 'SCI' }).expect(201)).body.id;
  await admin.put(`/classes/${school.classId}/subjects`, { subjects: [{ subjectId: maths }, { subjectId: science }] }).expect(200);
  const m = await staffMember('Maths Teacher');
  await admin.post(`/sections/${school.sectionA}/assignments`, { staffId: m.id, subjectId: maths }).expect(201);
  mathsTeacher = m.api;
  const s = await staffMember('Science Teacher');
  await admin.post(`/sections/${school.sectionA}/assignments`, { staffId: s.id, subjectId: science }).expect(201);
  scienceTeacher = s.api;
  const student = await t.admitStudent(admin, { name: 'Riya', sectionId: school.sectionA, rollNo: 1 });
  studentId = student.id;
  parent = t.as((await t.login(student.guardianPhone)).accessToken, school.instituteId);
});
afterAll(() => t.close());

describe('syllabus plan', () => {
  it('is written by the subject teacher, not by a teacher of another subject', async () => {
    const units = [
      { name: 'Rational numbers', topics: ['Properties', 'Representation on the number line'], plannedPeriods: 8, targetDate: addDays(today, -10) },
      { name: 'Linear equations', topics: ['Solving', 'Word problems'], plannedPeriods: 10, targetDate: addDays(today, 20) },
      { name: 'Quadrilaterals', topics: [], plannedPeriods: 6, targetDate: null },
    ];
    const denied = await scienceTeacher.put(`/curriculum/classes/${school.classId}/subjects/${maths}`, { units });
    expect(denied.status).toBe(403);
    const res = await mathsTeacher.put(`/curriculum/classes/${school.classId}/subjects/${maths}`, { units }).expect(200);
    expect(res.body.units).toBe(3);
    const plan = await admin.get(`/curriculum/classes/${school.classId}/subjects/${maths}`).expect(200);
    unitIds = plan.body.units.map((u: { id: string }) => u.id);
    expect(plan.body.units.map((u: { seq: number; name: string }) => `${u.seq} ${u.name}`)).toEqual(['1 Rational numbers', '2 Linear equations', '3 Quadrilaterals']);
    expect(plan.body.units[0].sections).toHaveLength(2);
  });

  it('keeps ids on re-save and drops removed units', async () => {
    const plan = await admin.get(`/curriculum/classes/${school.classId}/subjects/${maths}`).expect(200);
    const [first, second] = plan.body.units;
    await admin.put(`/curriculum/classes/${school.classId}/subjects/${maths}`, { units: [{ id: second.id, name: second.name, topics: second.topics, plannedPeriods: 12, targetDate: second.targetDate }, { id: first.id, name: first.name, topics: first.topics, plannedPeriods: 8, targetDate: first.targetDate }] }).expect(200);
    const after = await admin.get(`/curriculum/classes/${school.classId}/subjects/${maths}`).expect(200);
    expect(after.body.units.map((u: { id: string }) => u.id)).toEqual([second.id, first.id]);
    expect(after.body.units[0].plannedPeriods).toBe(12);
    // Put it back the way it was for the tests below.
    await admin.put(`/curriculum/classes/${school.classId}/subjects/${maths}`, { units: plan.body.units.map((u: { id: string; name: string; topics: string[]; plannedPeriods: number | null; targetDate: string | null }) => ({ id: u.id, name: u.name, topics: u.topics, plannedPeriods: u.plannedPeriods, targetDate: u.targetDate })) }).expect(200);
  });
});

describe('progress and coverage', () => {
  it('is recorded by the teacher of that subject in that section', async () => {
    const denied = await scienceTeacher.put(`/curriculum/sections/${school.sectionA}/units/${unitIds[0]}`, { status: 'completed' });
    expect(denied.status).toBe(403);
    const res = await mathsTeacher.put(`/curriculum/sections/${school.sectionA}/units/${unitIds[0]}`, { status: 'completed' }).expect(200);
    const m = res.body.subjects.find((s: { id: string }) => s.id === maths);
    expect(m.units[0]).toMatchObject({ status: 'completed', completedOn: today, startedOn: today });
    expect(m.coverage).toMatchObject({ total: 3, completed: 1, percent: 33, behind: 0 });
    await mathsTeacher.put(`/curriculum/sections/${school.sectionA}/units/${unitIds[1]}`, { status: 'in_progress', note: 'Half the class away for sports' }).expect(200);
    // Section B has no Maths teacher yet; the office can still record it.
    await admin.put(`/curriculum/sections/${school.sectionB}/units/${unitIds[1]}`, { status: 'in_progress' }).expect(200);
  });

  it('shows the office where every section stands', async () => {
    const res = await admin.get('/curriculum/overview').expect(200);
    const a = res.body.rows.find((r: { sectionName: string; subjectName: string }) => r.sectionName === 'A' && r.subjectName === 'Mathematics');
    expect(a).toMatchObject({ total: 3, completed: 1, inProgress: 1, behind: 0, percent: 33 });
    const b = res.body.rows.find((r: { sectionName: string; subjectName: string }) => r.sectionName === 'B' && r.subjectName === 'Mathematics');
    // Unit 1 passed its target date ten days ago without being completed in B.
    expect(b).toMatchObject({ total: 3, completed: 0, behind: 1, percent: 0 });
    expect(res.body.totals).toMatchObject({ planned: 2, behind: 1 });
    const sci = res.body.rows.find((r: { sectionName: string; subjectName: string }) => r.sectionName === 'A' && r.subjectName === 'Science');
    expect(sci.percent).toBeNull();
  });

  it('lets a family see what has been covered, without notes', async () => {
    const res = await parent.get(`/family/children/${studentId}/syllabus`).expect(200);
    const m = res.body.subjects.find((s: { name: string }) => s.name === 'Mathematics');
    expect(m.coverage.completed).toBe(1);
    expect(m.units[1]).toMatchObject({ name: 'Linear equations', status: 'in_progress' });
    expect(m.units[1].note).toBeUndefined();
  });
});
