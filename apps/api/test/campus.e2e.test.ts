// PTM slot booking, the gate register, birthday wishes, the office checklist and student logins.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../src/common/institute.js';
import { createTestApp, type TestApp, uniquePhone } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let admin: ReturnType<TestApp['as']>;
let teacher: { id: string; phone: string; api: ReturnType<TestApp['as']> };
let other: { id: string; phone: string; api: ReturnType<TestApp['as']> };
type Student = Awaited<ReturnType<TestApp['admitStudent']>>;
let riya: Student, kabir: Student;
let parent: ReturnType<TestApp['as']>;
let eventId: string;
let slotId: string;

const today = localDate('Asia/Kolkata');
const ptmDay = addDays(today, 7);

async function staffMember(name: string) {
  const phone = uniquePhone();
  const res = await school.admin.post('/staff', { name, phone, designation: 'TGT', roles: ['teacher', 'class_teacher'] }).expect(201);
  return { id: res.body.id as string, phone, api: t.as((await t.login(phone)).accessToken, school.instituteId) };
}

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  admin = school.admin;
  const maths = (await admin.post('/subjects', { name: 'Mathematics', code: 'MATH' }).expect(201)).body.id;
  await admin.put(`/classes/${school.classId}/subjects`, { subjects: [{ subjectId: maths }] }).expect(200);
  teacher = await staffMember('Anita Rao');
  other = await staffMember('Bharat Singh');
  await admin.patch(`/sections/${school.sectionA}`, { classTeacherId: teacher.id }).expect(200);
  await admin.post(`/sections/${school.sectionB}/assignments`, { staffId: other.id, subjectId: maths }).expect(201);
  riya = await t.admitStudent(admin, { name: 'Riya Sharma', sectionId: school.sectionA, rollNo: 1 });
  kabir = await t.admitStudent(admin, { name: 'Kabir', sectionId: school.sectionB, rollNo: 1 });
  parent = t.as((await t.login(riya.guardianPhone)).accessToken, school.instituteId);
  await admin.patch(`/students/${riya.id}`, { dob: `2014-${today.slice(5)}` }).expect(200);
});
afterAll(() => t.close());

describe('PTM slots', () => {
  it('cuts a window into slots per teacher, without duplicates on a re-run', async () => {
    eventId = (await admin.post('/calendar/events', { type: 'ptm', title: 'Term 1 PTM', startDate: ptmDay, endDate: ptmDay }).expect(201)).body.id;
    const res = await admin.post(`/ptm/events/${eventId}/slots`, { staffIds: [teacher.id, other.id], date: ptmDay, from: '09:00', to: '10:00', minutes: 15 }).expect(201);
    expect(res.body.created).toBe(8);
    const again = await admin.post(`/ptm/events/${eventId}/slots`, { staffIds: [teacher.id], date: ptmDay, from: '09:00', to: '10:00', minutes: 15 }).expect(201);
    expect(again.body.created).toBe(0);
    const events = await admin.get('/ptm/events').expect(200);
    expect(events.body[0]).toMatchObject({ id: eventId, slots: 8, teachers: 2, bookings: 0 });
  });

  it('offers a family only the teachers of their child, one booking per teacher', async () => {
    const res = await parent.get(`/family/children/${riya.id}/ptm`).expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].teachers.map((x: { name: string }) => x.name)).toEqual(['Anita Rao']);
    const slots = res.body[0].teachers[0].slots;
    expect(slots).toHaveLength(4);
    slotId = slots[1].id;
    const booked = await parent.post(`/family/children/${riya.id}/ptm/slots/${slotId}`, { note: 'Maths progress' }).expect(201);
    expect(booked.body.slot.startTime).toBe('09:15');
    const twice = await parent.post(`/family/children/${riya.id}/ptm/slots/${slots[2].id}`, {});
    expect(twice.status).toBe(409);
    await t.runNotifications();
    expect(t.whatsapp.to(teacher.phone).at(-1)?.text).toContain('Riya Sharma');
    const mine = await teacher.api.get('/me/ptm').expect(200);
    expect(mine.body[0].slots.find((s: { id: string }) => s.id === slotId).bookings[0]).toMatchObject({ studentName: 'Riya Sharma', note: 'Maths progress', sectionName: 'A' });
  });

  it('cannot delete a booked slot; a cancelled booking frees it', async () => {
    expect((await admin.delete(`/ptm/slots/${slotId}`)).status).toBe(409);
    const list = await parent.get(`/family/children/${riya.id}/ptm`).expect(200);
    const bookingId = list.body[0].teachers[0].booking.id;
    await parent.delete(`/family/children/${riya.id}/ptm/bookings/${bookingId}`).expect(204);
    const after = await parent.get(`/family/children/${riya.id}/ptm`).expect(200);
    expect(after.body[0].teachers[0].booking).toBeNull();
    expect(after.body[0].teachers[0].slots[1].free).toBe(1);
  });
});

describe('gate register', () => {
  it('logs a visitor in and out', async () => {
    const res = await admin.post('/gate', { name: 'Courier', purpose: 'Delivery', toMeet: 'Office', badgeNo: 'V3' }).expect(201);
    expect(res.body.outAt).toBeNull();
    const day = await admin.get('/gate').expect(200);
    expect(day.body.inside).toBe(1);
    const out = await admin.post(`/gate/${res.body.id}/out`).expect(201);
    expect(out.body.outAt).toBeTruthy();
  });

  it('records an early pickup and tells the family at once', async () => {
    const bad = await admin.post('/gate', { kind: 'early_pickup', name: 'Uncle' });
    expect(bad.status).toBe(400);
    await admin.post('/gate', { kind: 'early_pickup', name: 'Meera Sharma (mother)', studentId: riya.id, note: 'Dentist' }).expect(201);
    await t.runNotifications();
    const msg = t.whatsapp.to(riya.guardianPhone).at(-1)?.text ?? '';
    expect(msg).toContain('Riya Sharma left');
    expect(msg).toContain('with Meera Sharma (mother)');
  });
});

describe('birthday wishes and the office checklist', () => {
  it('wishes students whose birthday is today, once', async () => {
    // 09:00 local today is past the daily cut-off; earlier runs in this file may already have
    // claimed the day, so the check is on the whole conversation: exactly one wish.
    const at = new Date(`${today}T03:30:00Z`);
    await t.runNotifications(at);
    await t.runNotifications(at);
    await t.runNotifications();
    const msgs = t.whatsapp.to(riya.guardianPhone);
    expect(msgs.filter((m) => m.text.includes('Happy birthday, Riya'))).toHaveLength(1);
    expect(t.whatsapp.to(kabir.guardianPhone).some((m) => m.text.includes('Happy birthday'))).toBe(false);
  });

  it('shows the office what is left to do today', async () => {
    const res = await admin.get('/dashboards/office-checklist').expect(200);
    const keys = res.body.items.map((i: { key: string }) => i.key);
    expect(keys).toEqual(expect.arrayContaining(['student_attendance', 'staff_attendance', 'leave', 'cover', 'fees', 'birthdays', 'gate']));
    expect(res.body.items.find((i: { key: string }) => i.key === 'birthdays')).toMatchObject({ done: true, count: 1 });
    expect(res.body.items.find((i: { key: string }) => i.key === 'birthdays').detail).toContain('Riya Sharma');
    expect(res.body.items.find((i: { key: string }) => i.key === 'student_attendance').done).toBe(false);
  });
});

describe('student logins (USR-06)', () => {
  it('gives a student their own login that opens the family app for themselves only', async () => {
    const phone = uniquePhone();
    const res = await admin.post(`/students/${riya.id}/login`, { phone });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.userId).toBeTruthy();
    const me = t.as((await t.login(phone)).accessToken, school.instituteId);
    const children = await me.get('/family/children').expect(200);
    expect(children.body).toHaveLength(1);
    expect(children.body[0]).toMatchObject({ id: riya.id, relation: 'self', sectionName: 'A' });
    expect((await me.get(`/family/children/${kabir.id}/summary`)).status).toBe(404);
    expect((await me.get('/students')).status).toBe(403);
    await admin.delete(`/students/${riya.id}/login`).expect(204);
    expect((await me.get('/family/children').expect(200)).body).toHaveLength(0);
  });
});
