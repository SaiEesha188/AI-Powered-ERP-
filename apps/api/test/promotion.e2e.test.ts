// Year-end promotion (ACA-05): students move up a class into the next year, detained ones repeat,
// the highest class graduates.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../src/common/institute.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let admin: ReturnType<TestApp['as']>;
let nextYear: string;
let class9: string;
type Student = Awaited<ReturnType<TestApp['admitStudent']>>;
let riya: Student, kabir: Student, senior: Student;

const today = localDate('Asia/Kolkata');

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  admin = school.admin;
  class9 = (await admin.post('/classes', { name: 'Class 9', level: 9 }).expect(201)).body.id;
  const nine = (await admin.post('/sections', { classId: class9, name: 'A' }).expect(201)).body.id;
  riya = await t.admitStudent(admin, { name: 'Riya', sectionId: school.sectionA, rollNo: 1 });
  kabir = await t.admitStudent(admin, { name: 'Kabir', sectionId: school.sectionA, rollNo: 2 });
  senior = await t.admitStudent(admin, { name: 'Senior', sectionId: nine, rollNo: 1 });
  nextYear = (await admin.post('/academic-years', { name: 'Next', startDate: addDays(today, 166), endDate: addDays(today, 530) }).expect(201)).body.id;
});
afterAll(() => t.close());

describe('promotion', () => {
  it('previews where each section goes', async () => {
    const res = await admin.get(`/academic-years/${nextYear}/promotion-plan`).expect(200);
    const a = res.body.sections.find((s: { className: string; sectionName: string }) => s.className === 'Class 8' && s.sectionName === 'A');
    expect(a).toMatchObject({ students: 2, graduates: false, target: { className: 'Class 9', sectionName: 'A', exists: false } });
    const nine = res.body.sections.find((s: { className: string }) => s.className === 'Class 9');
    expect(nine).toMatchObject({ students: 1, graduates: true, target: null });
    expect((await admin.get(`/academic-years/${school.yearId}/promotion-plan`)).status).toBe(400);
  });

  it('moves students up, repeats the detained, graduates the seniors, and is safe to re-run', async () => {
    const res = await admin.post(`/academic-years/${nextYear}/promote`, { detainedStudentIds: [kabir.id] }).expect(201);
    expect(res.body).toMatchObject({ promoted: 1, detained: 1, graduated: 1, skipped: 0, sectionsCreated: 2 });
    const riyaDetail = await admin.get(`/students/${riya.id}`).expect(200);
    expect(riyaDetail.body.enrollments.map((e: { academicYear: string; className: string; status: string }) => `${e.academicYear}:${e.className}:${e.status}`).sort()).toEqual(['Current:Class 8:promoted', 'Next:Class 9:active']);
    const kabirDetail = await admin.get(`/students/${kabir.id}`).expect(200);
    expect(kabirDetail.body.enrollments.map((e: { academicYear: string; className: string; status: string }) => `${e.academicYear}:${e.className}:${e.status}`).sort()).toEqual(['Current:Class 8:detained', 'Next:Class 8:active']);
    const seniorDetail = await admin.get(`/students/${senior.id}`).expect(200);
    expect(seniorDetail.body.status).toBe('alumni');
    const again = await admin.post(`/academic-years/${nextYear}/promote`, {}).expect(201);
    expect(again.body).toMatchObject({ promoted: 0, detained: 0, graduated: 0, skipped: 0 });
  });
});
