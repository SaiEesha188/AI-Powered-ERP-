// Timetable (ACA-03/04), staff attendance and leave (M09), substitutions: a teacher goes on
// leave and the office covers their periods.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, isoWeekday, localDate } from '../src/common/institute.js';
import { createTestApp, type TestApp, uniquePhone } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let admin: ReturnType<TestApp['as']>;
let principal: ReturnType<TestApp['as']>;
let maths: string;
let science: string;
let t1: { id: string; phone: string; api: ReturnType<TestApp['as']> }; // class teacher of A, Maths in A and B
let t2: { id: string; phone: string; api: ReturnType<TestApp['as']> }; // Science in A
let slots: { id: string; label: string; isBreak: boolean }[];
let parent: ReturnType<TestApp['as']>;
let studentId: string;
let leaveId: string;
let clType: string;

const today = localDate('Asia/Kolkata');
// The next Monday after today: a working day on which T1 teaches periods 1 and 2.
const monday = addDays(today, (8 - isoWeekday(today)) % 7 || 7);

async function staffMember(name: string) {
  const phone = uniquePhone();
  const res = await school.admin.post('/staff', { name, phone, designation: 'TGT', roles: ['teacher', 'class_teacher'] }).expect(201);
  return { id: res.body.id as string, phone, api: t.as((await t.login(phone)).accessToken, school.instituteId) };
}

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  admin = school.admin;
  principal = t.as((await t.addMember(school.adminToken, school.instituteId, ['principal'])).token, school.instituteId);
  maths = (await admin.post('/subjects', { name: 'Mathematics', code: 'MATH' }).expect(201)).body.id;
  science = (await admin.post('/subjects', { name: 'Science', code: 'SCI' }).expect(201)).body.id;
  await admin.put(`/classes/${school.classId}/subjects`, { subjects: [{ subjectId: maths }, { subjectId: science }] }).expect(200);
  t1 = await staffMember('Anita Rao');
  t2 = await staffMember('Bharat Singh');
  await admin.patch(`/sections/${school.sectionA}`, { classTeacherId: t1.id }).expect(200);
  await admin.post(`/sections/${school.sectionA}/assignments`, { staffId: t1.id, subjectId: maths }).expect(201);
  await admin.post(`/sections/${school.sectionB}/assignments`, { staffId: t1.id, subjectId: maths }).expect(201);
  await admin.post(`/sections/${school.sectionA}/assignments`, { staffId: t2.id, subjectId: science }).expect(201);
  const student = await t.admitStudent(admin, { name: 'Riya', sectionId: school.sectionA, rollNo: 1 });
  studentId = student.id;
  parent = t.as((await t.login(student.guardianPhone)).accessToken, school.instituteId);
});
afterAll(() => t.close());

describe('bell schedule and section timetables (ACA-03)', () => {
  it('saves period slots in order', async () => {
    const res = await admin
      .put('/timetable/slots', {
        slots: [
          { label: 'Period 1', startTime: '08:00', endTime: '08:40' },
          { label: 'Period 2', startTime: '08:40', endTime: '09:20' },
          { label: 'Break', startTime: '09:20', endTime: '09:40', isBreak: true },
          { label: 'Period 3', startTime: '09:40', endTime: '10:20' },
        ],
      })
      .expect(200);
    slots = res.body;
    expect(slots.map((s) => s.label)).toEqual(['Period 1', 'Period 2', 'Break', 'Period 3']);
    expect((await admin.get('/timetable/slots').expect(200)).body).toHaveLength(4);
  });

  it('rejects overlapping slots', async () => {
    const res = await admin.put('/timetable/slots', { slots: [{ label: 'A', startTime: '08:00', endTime: '09:00' }, { label: 'B', startTime: '08:30', endTime: '09:30' }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('starts before');
  });

  it('fills a section timetable and refuses a break or a foreign subject', async () => {
    const [p1, p2, brk] = slots;
    await admin
      .put(`/timetable/sections/${school.sectionA}`, {
        entries: [
          { dayOfWeek: 1, slotId: p1!.id, subjectId: maths, staffId: t1.id },
          { dayOfWeek: 1, slotId: p2!.id, subjectId: science, staffId: t2.id },
          { dayOfWeek: 2, slotId: p1!.id, subjectId: maths, staffId: t1.id },
        ],
      })
      .expect(200);
    const res = await admin.get(`/timetable/sections/${school.sectionA}`).expect(200);
    expect(res.body.entries).toHaveLength(3);
    expect(res.body.entries[0]).toMatchObject({ dayOfWeek: 1, subjectName: 'Mathematics', staffName: 'Anita Rao' });
    expect(res.body.days).toEqual([1, 2, 3, 4, 5, 6]);
    const bad = await admin.put(`/timetable/sections/${school.sectionA}`, { entries: [{ dayOfWeek: 1, slotId: brk!.id, subjectId: maths }] });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toContain('break');
  });

  it('stops a teacher being in two sections at once (ACA-04)', async () => {
    const [p1, p2] = slots;
    const clash = await admin.put(`/timetable/sections/${school.sectionB}`, { entries: [{ dayOfWeek: 1, slotId: p1!.id, subjectId: maths, staffId: t1.id }] });
    expect(clash.status).toBe(409);
    expect(clash.body.message).toContain('Anita Rao already teaches Class 8 A on Monday, Period 1');
    await admin.put(`/timetable/sections/${school.sectionB}`, { entries: [{ dayOfWeek: 1, slotId: p2!.id, subjectId: maths, staffId: t1.id }] }).expect(200);
  });

  it('shows a teacher their own week and a family their child’s', async () => {
    const mine = await t1.api.get('/me/timetable').expect(200);
    expect(mine.body.entries).toHaveLength(3);
    expect(mine.body.entries.map((e: { className: string; sectionName: string }) => `${e.className}-${e.sectionName}`)).toEqual(['Class 8-A', 'Class 8-B', 'Class 8-A']);
    const fam = await parent.get(`/family/children/${studentId}/timetable`).expect(200);
    expect(fam.body.entries).toHaveLength(3);
    expect(fam.body.slots).toHaveLength(4);
  });
});

describe('leave (M09)', () => {
  it('seeds leave types and lets a teacher apply within balance', async () => {
    const types = await t1.api.get('/leave/types').expect(200);
    expect(types.body.map((x: { code: string }) => x.code)).toEqual(['CL', 'EL', 'SL']);
    clType = types.body.find((x: { code: string }) => x.code === 'CL').id;
    const res = await t1.api.post('/me/leave', { leaveTypeId: clType, startDate: monday, endDate: monday, reason: 'Family function' }).expect(201);
    expect(res.body).toMatchObject({ status: 'pending', days: 1, leaveCode: 'CL', staffName: 'Anita Rao' });
    leaveId = res.body.id;
    const mine = await t1.api.get('/me/leave').expect(200);
    expect(mine.body.balances.find((b: { code: string }) => b.code === 'CL')).toMatchObject({ daysPerYear: 12, used: 0, pending: 1, remaining: 11 });
  });

  it('refuses overlapping applications and applications beyond the balance', async () => {
    const overlap = await t1.api.post('/me/leave', { leaveTypeId: clType, startDate: addDays(monday, -1), endDate: addDays(monday, 1), reason: 'Overlap' });
    expect(overlap.status).toBe(409);
    const tooMany = await t1.api.post('/me/leave', { leaveTypeId: clType, startDate: addDays(monday, 7), endDate: addDays(monday, 30), reason: 'Long trip' });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.message).toContain('Only 11 days');
  });

  it('is approved by the principal, which marks staff attendance and messages the teacher', async () => {
    const pending = await principal.get('/leave/requests?status=pending').expect(200);
    expect(pending.body).toHaveLength(1);
    const denied = await admin.post(`/leave/requests/${leaveId}/approve`, {});
    expect(denied.status).toBe(403);
    const res = await principal.post(`/leave/requests/${leaveId}/approve`, { note: 'Enjoy' }).expect(201);
    expect(res.body.status).toBe('approved');
    const day = await admin.get(`/staff-attendance?date=${monday}`).expect(200);
    expect(day.body.staff.find((s: { staffId: string }) => s.staffId === t1.id)).toMatchObject({ status: 'leave', approvedLeave: 'Casual leave' });
    await t.runNotifications();
    const msgs = t.whatsapp.to(t1.phone);
    expect(msgs.at(-1)?.text).toContain('casual leave');
    expect(msgs.at(-1)?.text).toContain('approved');
    expect((await principal.post(`/leave/requests/${leaveId}/reject`, {})).status).toBe(409);
  });
});

describe('substitutions', () => {
  it('lists the absent teacher’s periods with free colleagues', async () => {
    const res = await admin.get(`/timetable/cover?date=${monday}`).expect(200);
    const anita = res.body.absent.find((a: { staffId: string }) => a.staffId === t1.id);
    expect(anita).toMatchObject({ name: 'Anita Rao', status: 'leave' });
    expect(anita.periods.map((p: { slotLabel: string; sectionName: string }) => `${p.slotLabel} ${p.sectionName}`)).toEqual(['Period 1 Class 8 · A', 'Period 2 Class 8 · B']);
    // Bharat is free in period 1 but teaches Science to A in period 2.
    expect(anita.periods[0].suggestions.map((s: { name: string }) => s.name)).toContain('Bharat Singh');
    expect(anita.periods[1].suggestions.map((s: { name: string }) => s.name)).not.toContain('Bharat Singh');
  });

  it('assigns a free colleague, refuses a busy one and tells the substitute', async () => {
    const cover = await admin.get(`/timetable/cover?date=${monday}`).expect(200);
    const [p1, p2] = cover.body.absent.find((a: { staffId: string }) => a.staffId === t1.id).periods;
    const busy = await principal.post('/timetable/substitutions', { date: monday, timetableEntryId: p2.entryId, substituteStaffId: t2.id });
    expect(busy.status).toBe(409);
    const res = await principal.post('/timetable/substitutions', { date: monday, timetableEntryId: p1.entryId, substituteStaffId: t2.id }).expect(201);
    expect(res.body.substitute.name).toBe('Bharat Singh');
    const wrongDay = await principal.post('/timetable/substitutions', { date: addDays(monday, 1), timetableEntryId: p1.entryId, substituteStaffId: t2.id });
    expect(wrongDay.status).toBe(400);
    const mine = await t2.api.get(`/me/timetable?date=${monday}`).expect(200);
    expect(mine.body.covering).toHaveLength(1);
    expect(mine.body.covering[0]).toMatchObject({ subjectName: 'Mathematics', sectionName: 'A', absentName: 'Anita Rao', slotLabel: 'Period 1' });
    const anita = await t1.api.get(`/me/timetable?date=${monday}`).expect(200);
    expect(anita.body.coveredBy[0]).toMatchObject({ substituteName: 'Bharat Singh' });
    await t.runNotifications();
    expect(t.whatsapp.to(t2.phone).at(-1)?.text).toContain('in place of Anita Rao');
    const again = await admin.get(`/timetable/cover?date=${monday}`).expect(200);
    expect(again.body.absent[0].periods[0].substitution).toMatchObject({ name: 'Bharat Singh' });
  });
});

describe('staff attendance', () => {
  it('is marked by the office, not by teachers', async () => {
    const denied = await t2.api.put('/staff-attendance', { date: today, records: [{ staffId: t2.id, status: 'present' }] });
    expect(denied.status).toBe(403);
    const res = await admin.put('/staff-attendance', { date: today, records: [{ staffId: t2.id, status: 'present', checkIn: '08:55' }, { staffId: t1.id, status: 'half_day', remark: 'Doctor' }] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.totals).toMatchObject({ marked: 2, present: 1, halfDay: 1 });
    const report = await admin.get(`/staff-attendance/report?from=${today}&to=${today}`).expect(200);
    expect(report.body.staff.find((s: { staffId: string }) => s.staffId === t2.id)).toMatchObject({ present: 1, percent: 100 });
    const csv = await admin.get(`/staff-attendance/report?from=${today}&to=${today}&format=csv`).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
  });
});
