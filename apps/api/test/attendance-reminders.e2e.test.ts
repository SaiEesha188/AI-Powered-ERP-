// The office nudges class teachers whose sections are still unmarked today.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp, uniquePhone } from './helpers.js';

let t: TestApp;
let tenant: Awaited<ReturnType<TestApp['createTenant']>>;
let admin: ReturnType<TestApp['as']>;
let teacherToken: string;

beforeAll(async () => {
  t = await createTestApp();
  tenant = await t.createTenant(await t.platformAdmin());
  admin = t.as(tenant.adminToken, tenant.instituteId);
  const year = await admin.post('/academic-years', { name: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).expect(201);
  await admin.post(`/academic-years/${year.body.id}/make-current`).expect(200);
  const phone = uniquePhone();
  const teacher = await admin.post('/staff', { name: 'Leela Iyer', phone, designation: 'PRT', roles: ['teacher', 'class_teacher'] }).expect(201);
  teacherToken = (await t.login(phone)).accessToken;
  await admin.post('/classes/quick-setup', { subjects: [], classes: [{ name: 'Class 3', level: 3, subjectCodes: [] }], sections: ['A', 'B'] }).expect(201);
  const sections = (await admin.get('/sections').expect(200)).body as { id: string; name: string }[];
  await admin.patch(`/sections/${sections.find((s) => s.name === 'A')!.id}`, { classTeacherId: teacher.body.id }).expect(200);
});
afterAll(() => t.close());

describe('attendance reminders', () => {
  it('reminds the class teachers of unmarked sections and lists sections without one', async () => {
    const res = await admin.post('/attendance/reminders').expect(200);
    expect(res.body.reminded + res.body.withoutClassTeacher.length).toBe(res.body.notMarked);
    // On a working day both sections are open and unmarked; on a holiday or Sunday neither is.
    if (res.body.notMarked > 0) {
      expect(res.body).toMatchObject({ notMarked: 2, reminded: 1, withoutClassTeacher: ['Class 3 · B'] });
    }
  });

  it('is for the office, not teachers', async () => {
    await t.as(teacherToken, tenant.instituteId).post('/attendance/reminders').expect(403);
  });
});
