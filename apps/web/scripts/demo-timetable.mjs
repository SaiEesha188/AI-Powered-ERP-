// Adds a bell schedule, a timetable for Class 8 A and B, a leave application for the class
// teacher (approved) and one substitution, so the timetable screens have something to show.
// Usage: API_LOG=<path to the API's log> node scripts/demo-timetable.mjs
import { readFileSync } from 'node:fs';

const API = 'http://localhost:3000';
const log = process.env.API_LOG;
if (!log) throw new Error('Set API_LOG to the API log file (OTP codes are printed there)');

async function call(token, instituteId, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-institute-id': instituteId },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
}

async function signIn(phone) {
  await fetch(`${API}/auth/otp/request`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) });
  await new Promise((r) => setTimeout(r, 400));
  const code = [...readFileSync(log, 'utf8').matchAll(new RegExp(`OTP for \\${phone}: (\\d{6})`, 'g'))].at(-1)?.[1];
  const tokens = await (await fetch(`${API}/auth/otp/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, code }) })).json();
  const me = await (await fetch(`${API}/me`, { headers: { authorization: `Bearer ${tokens.accessToken}` } })).json();
  const instituteId = me.memberships[0].instituteId;
  return { call: (method, path, body) => call(tokens.accessToken, instituteId, method, path, body) };
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const shift = (days) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const weekday = (date) => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};

const office = await signIn('+919000000002');
const principal = await signIn('+919000000003');
const teacher = await signIn('+919000000004');

// 1. Bell schedule: six periods with a break after the third.
const slots = await office.call('PUT', '/timetable/slots', {
  slots: [
    { label: 'Period 1', startTime: '08:00', endTime: '08:40' },
    { label: 'Period 2', startTime: '08:40', endTime: '09:20' },
    { label: 'Period 3', startTime: '09:20', endTime: '10:00' },
    { label: 'Break', startTime: '10:00', endTime: '10:20', isBreak: true },
    { label: 'Period 4', startTime: '10:20', endTime: '11:00' },
    { label: 'Period 5', startTime: '11:00', endTime: '11:40' },
    { label: 'Period 6', startTime: '11:40', endTime: '12:20' },
  ],
});
const periods = slots.filter((s) => !s.isBreak);

// 2. A second teacher so substitutions have someone to pick.
const staffList = await office.call('GET', '/staff');
let priya = staffList.find((s) => s.name === 'Priya Nair');
if (!priya) priya = await office.call('POST', '/staff', { name: 'Priya Nair', phone: '+919000000007', designation: 'TGT Science', roles: ['teacher'] });
const ravi = staffList.find((s) => s.phone === '+919000000004');

const classes = await office.call('GET', '/classes');
const class8 = classes.find((c) => c.name === 'Class 8');
const [maths, science] = class8.subjects;
const sections = await office.call('GET', '/sections');
const a = sections.find((s) => s.classId === class8.id && s.name === 'A');
const b = sections.find((s) => s.classId === class8.id && s.name === 'B');
if (!a.assignments.some((x) => x.staffId === priya.id)) await office.call('POST', `/sections/${a.id}/assignments`, { staffId: priya.id, subjectId: science.id });

// 3. Timetables: Ravi takes Maths, Priya takes Science; A and B alternate so nobody clashes.
const week = [1, 2, 3, 4, 5, 6];
const grid = (first, second) =>
  week.flatMap((day) =>
    periods.map((p, i) => {
      const odd = (i + day) % 2 === 0;
      const subject = odd ? first : second;
      return { dayOfWeek: day, slotId: p.id, subjectId: subject.id, staffId: subject.id === maths.id ? ravi.id : priya.id, room: odd ? '12' : 'Lab 2' };
    }),
  );
// Section A on even cells gets Maths; B gets the opposite so each teacher is in one place.
await office.call('PUT', `/timetable/sections/${a.id}`, { entries: grid(maths, science) });
// B has no sixth period, so both teachers are free then and can cover for each other.
await office.call('PUT', `/timetable/sections/${b.id}`, { entries: grid(science, maths).filter((e) => e.slotId !== periods[5].id) });

// 4. Ravi applies for next working day's leave; the principal approves; Priya covers one period.
const next = [1, 2, 3, 4, 5, 6].map((d) => shift(d)).find((d) => weekday(d) <= 6);
const types = await teacher.call('GET', '/leave/types');
const mine = await teacher.call('GET', '/me/leave');
let leave = mine.requests.find((r) => r.startDate === next && r.status !== 'cancelled');
if (!leave) {
  leave = await teacher.call('POST', '/me/leave', { leaveTypeId: types.find((t) => t.code === 'CL').id, startDate: next, endDate: next, reason: 'Family function' });
  await principal.call('POST', `/leave/requests/${leave.id}/approve`, { note: 'Approved. The office will arrange cover.' });
}
const cover = await principal.call('GET', `/timetable/cover?date=${next}`);
const absent = cover.absent.find((x) => x.staffId === ravi.id);
const open = absent?.periods.find((p) => !p.substitution && p.suggestions.length);
if (open) await principal.call('POST', '/timetable/substitutions', { date: next, timetableEntryId: open.entryId, substituteStaffId: open.suggestions[0].staffId });

// 5. Today's staff register.
await office.call('PUT', '/staff-attendance', { date: today, records: [{ staffId: ravi.id, status: 'present', checkIn: '07:52' }, { staffId: priya.id, status: 'present', checkIn: '08:05' }] });

console.log(`Demo timetable added: ${periods.length} periods, Class 8 A and B filled, leave on ${next} approved${open ? ' with one substitution' : ''}.`);
