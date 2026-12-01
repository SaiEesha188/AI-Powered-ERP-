// Adds a PTM next week with slots for every teacher and one booking, a couple of gate entries,
// a birthday today for Aarav, and a student login for Isha (+919000000009).
// Usage: API_LOG=<path to the API's log> node scripts/demo-campus.mjs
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
  return (method, path, body) => call(tokens.accessToken, instituteId, method, path, body);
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
const parent = await signIn('+919000000005');

// 1. A PTM next week (a working day) with 10-minute slots for every teacher.
let ptmDay = shift(7);
while (weekday(ptmDay) === 7) ptmDay = shift(8);
let event = (await office('GET', '/ptm/events')).find((e) => e.title === 'Term 1 parent-teacher meeting');
if (!event) {
  const created = await office('POST', '/calendar/events', { type: 'ptm', title: 'Term 1 parent-teacher meeting', description: 'Classrooms, 9 AM to 12 noon. Please book a slot with each teacher.', startDate: ptmDay, endDate: ptmDay });
  event = { id: created.id, startDate: ptmDay };
}
const staff = await office('GET', '/staff');
const teachers = staff.filter((s) => s.status === 'active' && s.roles.some((r) => r === 'teacher' || r === 'class_teacher'));
await office('POST', `/ptm/events/${event.id}/slots`, { staffIds: teachers.map((t) => t.id), date: event.startDate, from: '09:00', to: '12:00', minutes: 10 });

// Aarav's family books the second slot with the first teacher who has one free.
const children = await parent('GET', '/family/children');
const aarav = children.find((c) => c.name.startsWith('Aarav'));
const options = await parent('GET', `/family/children/${aarav.id}/ptm`);
const teacher = options.find((e) => e.id === event.id)?.teachers.find((t) => !t.booking && t.slots.some((s) => s.free > 0));
if (teacher) await parent('POST', `/family/children/${aarav.id}/ptm/slots/${teacher.slots.find((s) => s.free > 0 && s.startTime >= '09:10').id}`, { note: 'Maths homework and reading' });

// 2. Gate register: a visitor still inside and a courier who left.
const gate = await office('GET', '/gate');
if (!gate.entries.length) {
  await office('POST', '/gate', { name: 'Suresh Kumar', phone: '+919811100011', purpose: 'Admission enquiry for Class 6', toMeet: 'Admissions office', badgeNo: 'V1' });
  const courier = await office('POST', '/gate', { name: 'BlueDart courier', purpose: 'Parcel for the office', toMeet: 'Reception', badgeNo: 'V2' });
  await office('POST', `/gate/${courier.id}/out`);
}

// 3. Aarav's birthday is today (the daily job wishes the family after 07:30).
await office('PATCH', `/students/${aarav.id}`, { dob: `2013-${today.slice(5)}` });

// 4. A login for Isha herself.
const isha = children.find((c) => c.name.startsWith('Isha'));
if (isha) await office('POST', `/students/${isha.id}/login`, { phone: '+919000000009' });

console.log(`Demo campus added: PTM on ${event.startDate} with ${teachers.length} teachers (one slot booked), gate entries, Aarav's birthday today, student login +919000000009 for Isha.`);
