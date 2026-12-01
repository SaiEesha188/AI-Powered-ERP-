// Adds syllabus plans for Class 8 Maths and Science and some progress in section A.
// Usage: API_LOG=<path to the API's log> node scripts/demo-curriculum.mjs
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
const teacher = await signIn('+919000000004');

const classes = await office('GET', '/classes');
const class8 = classes.find((c) => c.name === 'Class 8');
const [maths, science] = class8.subjects;
const sections = await office('GET', '/sections');
const a = sections.find((s) => s.classId === class8.id && s.name === 'A');

const mathsUnits = [
  { name: 'Rational numbers', topics: ['Properties', 'Number line', 'Between two rationals'], plannedPeriods: 10, targetDate: shift(-60) },
  { name: 'Linear equations in one variable', topics: ['Solving', 'Word problems'], plannedPeriods: 12, targetDate: shift(-35) },
  { name: 'Understanding quadrilaterals', topics: ['Polygons', 'Angle sum', 'Parallelograms'], plannedPeriods: 10, targetDate: shift(-10) },
  { name: 'Data handling', topics: ['Bar graphs', 'Pie charts', 'Probability'], plannedPeriods: 8, targetDate: shift(15) },
  { name: 'Squares and square roots', topics: ['Patterns', 'Estimation'], plannedPeriods: 9, targetDate: shift(40) },
  { name: 'Cubes and cube roots', topics: [], plannedPeriods: 6, targetDate: shift(60) },
];
const scienceUnits = [
  { name: 'Crop production and management', topics: ['Soil', 'Irrigation', 'Harvesting'], plannedPeriods: 8, targetDate: shift(-50) },
  { name: 'Microorganisms', topics: ['Friend and foe', 'Food preservation'], plannedPeriods: 8, targetDate: shift(-20) },
  { name: 'Coal and petroleum', topics: ['Fossil fuels', 'Conservation'], plannedPeriods: 6, targetDate: shift(10) },
  { name: 'Combustion and flame', topics: ['Types of combustion', 'Fire control'], plannedPeriods: 7, targetDate: shift(35) },
  { name: 'Cell structure', topics: ['Parts of a cell', 'Plant vs animal cells'], plannedPeriods: 8, targetDate: shift(70) },
];
const keep = (existing, wanted) => wanted.map((u) => ({ ...u, id: existing.units.find((e) => e.name === u.name)?.id }));
await teacher('PUT', `/curriculum/classes/${class8.id}/subjects/${maths.id}`, { units: keep(await teacher('GET', `/curriculum/classes/${class8.id}/subjects/${maths.id}`), mathsUnits) });
await office('PUT', `/curriculum/classes/${class8.id}/subjects/${science.id}`, { units: keep(await office('GET', `/curriculum/classes/${class8.id}/subjects/${science.id}`), scienceUnits) });

// Section A: Maths is on track; Science has fallen behind on one unit.
const plan = await office('GET', `/curriculum/sections/${a.id}`);
const status = (subjectId, name, s) => office('PUT', `/curriculum/sections/${a.id}/units/${plan.subjects.find((x) => x.id === subjectId).units.find((u) => u.name === name).id}`, { status: s });
await status(maths.id, 'Rational numbers', 'completed');
await status(maths.id, 'Linear equations in one variable', 'completed');
await status(maths.id, 'Understanding quadrilaterals', 'completed');
await status(maths.id, 'Data handling', 'in_progress');
await status(science.id, 'Crop production and management', 'completed');
await status(science.id, 'Microorganisms', 'in_progress');

console.log(`Demo curriculum added: ${mathsUnits.length} Maths units and ${scienceUnits.length} Science units for Class 8, with progress in section A.`);
