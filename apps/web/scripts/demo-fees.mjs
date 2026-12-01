// Adds a Class 8 fee structure, assigns it, gives one student a concession and records a few
// counter payments, so the fees screens have something to show. Creates an accountant login
// (+919000000008) for the counter.
// Usage: API_LOG=<path to the API's log> node scripts/demo-fees.mjs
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

const office = await signIn('+919000000002');
const users = await office('GET', '/users');
if (!users.some((u) => u.phone === '+919000000008')) await office('POST', '/users', { name: 'Kiran Accounts', phone: '+919000000008', roles: ['accountant'] });
const accountant = await signIn('+919000000008');

const heads = await office('GET', '/fees/heads');
const head = (name) => heads.find((h) => h.name === name).id;
const classes = await office('GET', '/classes');
const class8 = classes.find((c) => c.name === 'Class 8');
let structure = (await office('GET', '/fees/structures')).find((s) => s.classId === class8.id);
if (!structure) {
  structure = await office('POST', '/fees/structures', {
    classId: class8.id,
    name: 'Class 8 fees',
    items: [
      { headId: head('Annual charges'), label: 'At admission', amount: 8000, dueDate: shift(-150) },
      { headId: head('Tuition fee'), label: 'Term 1', amount: 18000, dueDate: shift(-120) },
      { headId: head('Examination fee'), label: 'Term 1', amount: 1500, dueDate: shift(-60) },
      { headId: head('Tuition fee'), label: 'Term 2', amount: 18000, dueDate: shift(-5) },
      { headId: head('Examination fee'), label: 'Term 2', amount: 1500, dueDate: shift(45) },
    ],
  });
}
await office('POST', `/fees/structures/${structure.id}/assign`, {});

const students = await office('GET', '/students');
const rohan = students.find((s) => s.name.startsWith('Rohan'));
if (rohan) await office('PUT', `/fees/students/${rohan.id}/concession`, { concessionPercent: 25, concessionNote: 'Sibling discount' });

// Payments: Aarav fully paid up to term 1 and part of term 2; Isha paid term 1 late; Rohan owes.
const pay = async (name, title, amount, method, daysAgo, reference) => {
  const st = students.find((s) => s.name.startsWith(name));
  const inv = (await office('GET', `/fees/invoices?studentId=${st.id}`)).find((i) => i.title === title);
  if (!inv || inv.status !== 'open' || inv.balance < amount) return;
  await accountant('POST', `/fees/invoices/${inv.id}/payments`, { amount, method, reference, paidOn: shift(-daysAgo) });
};
await pay('Aarav', 'Annual charges · At admission', 8000, 'cheque', 140, 'CHQ 004512');
await pay('Aarav', 'Tuition fee · Term 1', 18000, 'upi', 110, 'UPI 8821');
await pay('Aarav', 'Examination fee · Term 1', 1500, 'cash', 55);
await pay('Aarav', 'Tuition fee · Term 2', 10000, 'upi', 1, 'UPI 9930');
await pay('Isha', 'Annual charges · At admission', 8000, 'cash', 130);
await pay('Isha', 'Tuition fee · Term 1', 18000, 'bank_transfer', 70, 'NEFT 77120');
await pay('Rohan', 'Annual charges · At admission', 6000, 'cash', 100);

console.log('Demo fees added: Class 8 structure assigned, a concession for Rohan, seven counter payments. Accountant login: +919000000008.');
