// Quick setup for a new school: classes, sections this year and subjects in one step.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp, uniquePhone } from './helpers.js';

let t: TestApp;
let tenant: Awaited<ReturnType<TestApp['createTenant']>>;
let admin: ReturnType<TestApp['as']>;

const body = {
  subjects: [
    { name: 'English', code: 'ENG' },
    { name: 'Mathematics', code: 'MATH' },
    { name: 'EVS', code: 'EVS' },
    { name: 'Science', code: 'SCI' },
  ],
  classes: [
    { name: 'Class 5', level: 5, subjectCodes: ['ENG', 'MATH', 'EVS'] },
    { name: 'Class 6', level: 6, subjectCodes: ['ENG', 'MATH', 'SCI'] },
  ],
  sections: ['A', 'B'],
};

beforeAll(async () => {
  t = await createTestApp();
  tenant = await t.createTenant(await t.platformAdmin());
  admin = t.as(tenant.adminToken, tenant.instituteId);
});
afterAll(() => t.close());

describe('quick setup', () => {
  it('needs a current year before it can create sections', async () => {
    await admin.post('/classes/quick-setup', body).expect(400);
    // Nothing was half-created.
    expect((await admin.get('/classes').expect(200)).body).toEqual([]);
  });

  it('creates subjects, classes, class subjects and sections in one call', async () => {
    const year = await admin.post('/academic-years', { name: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' }).expect(201);
    await admin.post(`/academic-years/${year.body.id}/make-current`).expect(200);

    const res = await admin.post('/classes/quick-setup', body).expect(201);
    expect(res.body).toEqual({ subjects: 4, classes: 2, sections: 4 });

    const classes = (await admin.get('/classes').expect(200)).body as { name: string; subjects: { code: string }[] }[];
    expect(classes.map((c) => c.name)).toEqual(['Class 5', 'Class 6']);
    expect(classes[0]!.subjects.map((s) => s.code).sort()).toEqual(['ENG', 'EVS', 'MATH']);
    expect(classes[1]!.subjects.map((s) => s.code).sort()).toEqual(['ENG', 'MATH', 'SCI']);
    const sections = (await admin.get('/sections').expect(200)).body as { className: string; name: string }[];
    expect(sections.map((s) => `${s.className} ${s.name}`)).toEqual(['Class 5 A', 'Class 5 B', 'Class 6 A', 'Class 6 B']);
  });

  it('only fills gaps when run again', async () => {
    const res = await admin
      .post('/classes/quick-setup', {
        subjects: [...body.subjects, { name: 'Hindi', code: 'hin' }],
        classes: [...body.classes.map((c) => ({ ...c, subjectCodes: [...c.subjectCodes, 'HIN'] })), { name: 'Class 7', level: 7, subjectCodes: ['ENG'] }],
        sections: ['A', 'B', 'C'],
      })
      .expect(201);
    expect(res.body).toEqual({ subjects: 1, classes: 1, sections: 5 });
    const classes = (await admin.get('/classes').expect(200)).body as { name: string; subjects: { code: string }[] }[];
    expect(classes[0]!.subjects.map((s) => s.code).sort()).toEqual(['ENG', 'EVS', 'MATH', 'hin']);
  });

  it('rejects an unknown subject code and is for people who manage academics', async () => {
    await admin.post('/classes/quick-setup', { subjects: [], classes: [{ name: 'Class 9', level: 9, subjectCodes: ['NOPE'] }], sections: [] }).expect(400);
    const phone = uniquePhone();
    await admin.post('/staff', { name: 'Tara Teacher', phone, designation: 'TGT' }).expect(201);
    const teacher = t.as((await t.login(phone)).accessToken, tenant.instituteId);
    await teacher.post('/classes/quick-setup', body).expect(403);
  });
});
