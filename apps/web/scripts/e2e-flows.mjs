// End-to-end user journeys through the real UI, on a brand-new institute so demo data stays clean.
// The platform team onboards a school; the office sets it up; a teacher takes attendance and posts
// homework; a parent sees it all; the office runs fees and exams.
// Usage: node scripts/e2e-flows.mjs [step ...]   (state is kept in screenshots/e2e-state.json so
// steps can be re-run one at a time; `node scripts/e2e-flows.mjs fresh` starts a new institute.)
// Needs the API (:3000) and the web app (:3001) running.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const WEB = 'http://localhost:3001';
const PROXY = `${WEB}/api`; // the browser reaches the API through the web app's /api rewrite
const API = 'http://localhost:3000';
const STATE = 'screenshots/e2e-state.json';
await mkdir('screenshots/e2e', { recursive: true });

const args = process.argv.slice(2);
let state = !args.includes('fresh') && existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : null;
if (!state) {
  const run = String(Date.now()).slice(-6);
  state = {
    run,
    subdomain: `e2e-${run}`,
    school: `E2E Public School ${run}`,
    admin: `70${run}01`,
    teacher: `71${run}02`,
    teacher2: `71${run}03`,
    parent: `72${run}04`,
    accountant: `73${run}05`,
  };
}
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));
save();

const browser = await chromium.launch({ channel: 'msedge', headless: process.env.HEADED !== '1' });
const issues = [];

async function open(size = 'desktop') {
  const context = await browser.newContext(size === 'mobile' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => localStorage.setItem('erp.push.dismissed', '1'));
  const page = await context.newPage();
  pages.push(page);
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(90000);
  page.on('pageerror', (e) => issues.push(`[${current}] pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('Failed to load resource') && issues.push(`[${current}] console: ${m.text().includes('hydrated') ? m.text().slice(-1500) : m.text().slice(0, 300)}`));
  page.on('response', async (r) => {
    if (!r.url().startsWith(PROXY) || r.status() < 400) return;
    const i = issues.push(`[${current}] api ${r.request().method()} ${r.url().slice(PROXY.length)} -> ${r.status()}`) - 1;
    r.text().then((b) => (issues[i] += ` ${b.slice(0, 300)}`)).catch(() => {});
  });
  return page;
}

let current = '';
const pages = [];

async function login(page, phone, experience) {
  await page.goto(`${WEB}/login`);
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByLabel('Mobile number').press('Enter');
  const code = page.getByLabel('6-digit code');
  await code.waitFor();
  await page.waitForFunction(() => document.querySelector('input[autocomplete="one-time-code"], input[inputmode="numeric"]')?.value?.length === 6, null, { timeout: 10000 }).catch(() => {});
  await code.press('Enter');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 });
  if (new URL(page.url()).pathname === '/select') {
    const titles = { admin: 'School office', teacher: 'Teacher', parent: 'Family', platform: 'Platform console' };
    await page.getByRole('button', { name: new RegExp(`^${titles[experience]}`) }).first().click();
  }
  await page.waitForURL((u) => u.pathname.startsWith(`/${experience}`), { timeout: 20000 });
  await page.waitForLoadState('networkidle');
}

const dialog = (page) => page.getByRole('dialog').last();

async function toast(page, text) {
  await page.getByText(text, { exact: false }).first().waitFor({ timeout: 10000 });
}

async function go(page, path) {
  await page.goto(`${WEB}${path}`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
}

async function shot(page, name) {
  await page.screenshot({ path: `screenshots/e2e/${name}.png`, fullPage: true });
}

// ---------------------------------------------------------------------------------------------

const steps = {
  async onboard() {
    const page = await open();
    await login(page, '+919000000001', 'platform');
    await page.getByRole('button', { name: 'Onboard institute' }).click();
    const d = dialog(page);
    const names = d.getByLabel('Name');
    await names.nth(0).fill(`E2E Trust ${state.run}`);
    await names.nth(1).fill(state.school);
    await d.getByLabel('Board').fill('CBSE');
    await d.getByLabel('Subdomain').fill(state.subdomain);
    await names.nth(2).fill('Asha Office');
    await d.getByLabel('Mobile').fill(state.admin);
    await d.getByRole('button', { name: 'Create institute' }).click();
    await toast(page, 'Institute created');
    await page.getByText(state.school).waitFor();
    await shot(page, 'platform');
    await page.context().close();
  },

  async setup() {
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await shot(page, 'admin-first-dashboard');
    await go(page, '/admin/classes');
    for (const [name, code] of [
      ['Mathematics', 'MATH'],
      ['English', 'ENG'],
    ]) {
      await page.getByRole('button', { name: /subject/i }).first().click();
      const d = dialog(page);
      await d.getByLabel('Name').fill(name);
      await d.getByLabel('Code').fill(code);
      await d.getByRole('button', { name: 'Create' }).click();
      await d.waitFor({ state: 'detached' });
    }
    await page.getByRole('button', { name: /^New class|^Add class|class$/i }).first().click();
    let d = dialog(page);
    await d.getByLabel('Name').fill('Class 5');
    await d.getByLabel('Level').fill('5');
    await d.getByRole('button', { name: 'Create' }).click();
    await d.waitFor({ state: 'detached' });
    await page.getByText('Class 5').first().waitFor();
    await shot(page, 'classes-after-create');
    await page.context().close();
  },

  async year() {
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await page.getByText('Get your school ready').waitFor();
    await shot(page, 'setup-guide');
    await go(page, '/admin/classes');
    await page.getByRole('link', { name: 'Set up the year' }).click();
    await page.waitForURL(/\/admin\/years/);
    await page.getByRole('button', { name: 'Create this year' }).click();
    const d = dialog(page);
    // The first year comes pre-filled with the current April–March school year.
    if (!(await d.getByLabel('Starts').inputValue()).endsWith('-04-01')) throw new Error('year not pre-filled');
    await d.getByRole('button', { name: 'Create' }).click();
    await toast(page, 'set as current');
    await go(page, '/admin/classes');
    if (await page.getByText('Set the current academic year').count()) throw new Error('banner still shown');
    await page.context().close();
  },

  async people() {
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await go(page, '/admin/staff');
    for (const [name, phone, designation, roles] of [
      ['Meena Teacher', state.teacher, 'TGT Mathematics', ['Teacher']],
      ['Kiran Teacher', state.teacher2, 'TGT English', ['Teacher']],
      ['Anil Accounts', state.accountant, 'Accountant', ['Accountant']],
      ['Prakash Principal', (state.principal ??= `74${state.run}06`), 'Principal', ['Principal']],
    ]) {
      if (await page.getByText(name).count()) continue; // added on an earlier run
      await page.getByRole('button', { name: /Add staff|Add a staff/i }).first().click();
      const d = dialog(page);
      await d.getByLabel('Full name').fill(name);
      await d.getByLabel('Mobile').fill(phone);
      await d.getByLabel('Designation').fill(designation);
      // Default role is teacher; set exactly the wanted roles.
      for (const cb of await d.getByRole('checkbox').all()) {
        const label = (await cb.evaluate((el) => el.closest('label')?.innerText ?? '')).split('\n')[0].trim();
        const want = roles.includes(label);
        if ((await cb.isChecked()) !== want) await cb.click();
      }
      await d.getByRole('button', { name: 'Add staff' }).click();
      await d.waitFor({ state: 'detached' });
      await page.getByText(name).first().waitFor();
    }
    await shot(page, 'staff');

    // Section A with Meena as class teacher, both subjects, subject teachers.
    await go(page, '/admin/classes');
    let d;
    if (!(await page.getByText('Class 5 · A').count())) {
      await page.getByRole('button', { name: 'Section' }).first().click();
      d = dialog(page);
      await d.getByLabel('Name').fill('A');
      await d.getByLabel('Class teacher').selectOption({ label: 'Meena Teacher' });
      await d.getByRole('button', { name: 'Create' }).click();
      await d.waitFor({ state: 'detached' });
    }
    await page.getByRole('button', { name: 'Edit' }).first().click();
    d = dialog(page);
    for (const subject of ['Mathematics', 'English']) {
      const cb = d.getByRole('checkbox', { name: new RegExp(subject) });
      if (!(await cb.isChecked())) await cb.click();
    }
    await d.getByLabel('Mathematics periods per week').fill('6');
    await d.getByRole('button', { name: 'Save' }).click();
    await d.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Assign' }).first().click();
    d = dialog(page);
    for (const [subject, teacher] of [
      ['Mathematics', 'Meena Teacher'],
      ['English', 'Kiran Teacher'],
    ]) {
      if (await d.locator('li', { hasText: subject }).count()) continue;
      await d.getByLabel('Subject', { exact: true }).selectOption({ label: subject });
      await d.getByLabel('Teacher', { exact: true }).selectOption({ label: teacher });
      await d.getByRole('button', { name: 'Add' }).click();
      await d.locator('li', { hasText: subject }).first().waitFor();
      await page.waitForTimeout(500);
    }
    await shot(page, 'section-assign');
    await page.keyboard.press('Escape');

    // Admit two students; the second shares the first one's parent (siblings).
    await go(page, '/admin/students');
    for (const [name, roll] of [
      ['Anya Rao', '1'],
      ['Bala Rao', '2'],
    ]) {
      if (await page.getByText(name).count()) continue;
      await page.getByRole('button', { name: /^Admit/ }).first().click();
      d = dialog(page);
      await d.getByLabel('Full name').first().fill(name);
      await d.getByLabel('Date of birth').fill('2016-06-15');
      await d.getByLabel('Gender').selectOption(name.startsWith('Anya') ? 'female' : 'male');
      const sec = d.getByLabel(/and section/i);
      const opt = await sec.locator('option', { hasText: 'Class 5' }).first().getAttribute('value');
      await sec.selectOption(opt);
      await d.getByLabel('Roll number').fill(roll);
      await d.getByLabel('Name', { exact: true }).fill('Ramesh Rao');
      await d.getByLabel('Mobile').fill(state.parent);
      await d.getByRole('button', { name: 'Admit' }).click();
      await toast(page, `${name} admitted`);
      await d.waitFor({ state: 'detached' });
    }
    await page.getByText('Bala Rao').first().waitFor();
    await shot(page, 'students');
    await page.context().close();
  },

  async teacher() {
    const page = await open('mobile');
    await login(page, `+91${state.teacher}`, 'teacher');
    await shot(page, 'teacher-home');
    // Attendance: everyone present except Bala.
    await page.getByRole('link', { name: /Class 5 · A/ }).first().click();
    await page.waitForURL(/\/teacher\/attendance\//);
    await page.getByRole('group', { name: 'Status for Bala Rao' }).getByRole('button', { name: 'A', exact: true }).click();
    await page.getByRole('button', { name: /Save attendance|Update attendance/ }).click();
    await toast(page, /will be alerted|Attendance saved/.source.includes('|') ? 'Saved' : 'Saved');
    await shot(page, 'teacher-attendance-saved');
    // Homework for tomorrow.
    await go(page, '/teacher/homework/new');
    await page.getByRole('button', { name: 'Class 5 · A' }).click();
    await page.getByRole('button', { name: 'Mathematics' }).click();
    await page.getByLabel('What to do').fill('Exercise 4.1, questions 1 to 8');
    await page.getByLabel('Instructions').fill('Show your working.');
    const due = page.getByRole('button', { name: 'Tomorrow' });
    if (await due.count()) await due.click();
    else await page.getByLabel('Due').fill(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/teacher\/homework(\?|$)/, { timeout: 20000 }).catch(() => {});
    await go(page, '/teacher/homework');
    await page.getByText('Exercise 4.1').first().waitFor();
    await shot(page, 'teacher-homework');
    await page.context().close();
  },

  async notices() {
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await go(page, '/admin/circulars');
    let d;
    if (!(await page.getByText('Annual day consent').count())) {
    await page.getByRole('button', { name: 'New circular' }).click();
    d = dialog(page);
    await d.getByLabel('Title').fill('Annual day consent');
    await d.getByLabel('Message').fill('Annual day is on 20 December. Please confirm your child can take part.');
    await d.getByRole('checkbox', { name: /I agree/ }).check();
    await d.getByRole('button', { name: /Publish|Send for approval/ }).click();
    const sendNow = page.getByRole('button', { name: 'Send now' });
    if (await sendNow.waitFor({ timeout: 3000 }).then(() => true, () => false)) await sendNow.click();
    await d.waitFor({ state: 'detached' });
    }
    await page.getByText('Annual day consent').first().waitFor();
    await go(page, '/admin/calendar');
    await page.getByRole('button', { name: 'Add holiday or event' }).click();
    d = dialog(page);
    await d.getByRole('button', { name: 'Holiday', exact: true }).click();
    await d.getByLabel('Title').fill('Christmas');
    await d.getByLabel('From', { exact: true }).fill('2026-12-25');
    await d.getByLabel('To', { exact: true }).fill('2026-12-25');
    await d.getByRole('button', { name: /Add and notify|Send for approval/ }).click();
    await d.waitFor({ state: 'detached' });
    await shot(page, 'calendar');
    await page.context().close();
  },

  async fees() {
    const page = await open();
    await login(page, `+91${state.accountant}`, 'admin');
    await shot(page, 'accountant-home');
    await go(page, '/admin/fees');
    await page.getByRole('tab', { name: 'Structures' }).click();
    await page.waitForLoadState('networkidle');
    await page.getByText(/No fee structures yet|per student/).first().waitFor();
    await shot(page, 'fees-structures-empty');
    if (!(await page.getByText(/per student/).count())) {
      // A new school has no fee heads: add one first.
      const heads = page.getByRole('textbox', { name: 'Head' });
      if (!(await heads.count())) await page.getByRole('button', { name: 'Head', exact: true }).click();
      if (!(await heads.first().inputValue())) {
        await heads.first().fill('Tuition');
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await toast(page, 'Fee heads saved');
      }
      await page.getByRole('button', { name: 'New structure' }).click();
      const d = dialog(page);
      await d.getByRole('textbox', { name: 'Amount' }).first().fill('12000');
      await d.getByRole('textbox', { name: 'Due date' }).first().fill(new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
      await d.getByRole('button', { name: /Save/ }).click();
      await page.getByText(/^Assign “.*” to every student of /).waitFor();
      await dialog(page).getByRole('button', { name: 'Assign and raise invoices' }).click();
      await toast(page, 'new invoice');
    }
    if (await page.getByText('0 students assigned').count()) {
      await page.getByRole('button', { name: /Assign to/ }).first().click();
      await dialog(page).getByRole('button', { name: 'Assign and raise invoices' }).click();
      await toast(page, 'new invoice');
    }
    await shot(page, 'fees-structures');
    await page.getByRole('tab', { name: 'Invoices' }).click();
    await page.getByText('Anya Rao').first().click();
    const d = dialog(page);
    await d.getByLabel('Amount (₹)').fill('5000');
    await d.getByRole('button', { name: /Issue receipt/ }).click();
    await toast(page, 'issued');
    await shot(page, 'fees-receipt');
    await page.context().close();

    // The parent pays the rest online (console gateway in development) and sees the receipt.
    const p = await open('mobile');
    await login(p, `+91${state.parent}`, 'parent');
    await p.getByRole('tablist', { name: 'Choose child' }).getByRole('tab', { name: /Anya/ }).click();
    await go(p, '/parent/fees');
    await shot(p, 'parent-fees');
    await p.getByRole('button', { name: /Pay/ }).first().click();
    await p.waitForURL(/\/parent\/fees\/receipts\//, { timeout: 20000 });
    await p.getByText(/Receipt|receipt/).first().waitFor();
    await shot(p, 'parent-receipt');
    await p.context().close();
  },

  async exams() {
    const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await go(page, '/admin/exams');
    if (!(await page.getByText('Unit Test 1').count())) {
      await page.getByRole('button', { name: /New exam|Create the first/ }).first().click();
      const d = dialog(page);
      await d.getByLabel('Name').fill('Unit Test 1');
      const type = d.getByLabel('Type');
      await type.selectOption({ index: 1 });
      await d.getByLabel('From', { exact: true }).fill(day(-1));
      await d.getByLabel('To', { exact: true }).fill(day(0));
      await d.getByLabel('Max marks per paper').fill('50');
      await d.getByLabel('Pass marks').fill('17');
      await d.getByRole('checkbox', { name: /Class 5/ }).check();
      await d.getByRole('button', { name: /Create/ }).click();
      await d.waitFor({ state: 'detached' });
    }
    await go(page, '/admin/exams');
    await page.getByText('Unit Test 1').first().click();
    await page.waitForURL(/\/admin\/exams\/[0-9a-f-]{36}/);
    state.examUrl = new URL(page.url()).pathname;
    // Date every paper, then publish the date sheet.
    await page.getByRole('cell', { name: 'Mathematics' }).waitFor();
    const edits = page.getByRole('button', { name: 'Edit' });
    const n = await edits.count();
    for (let i = 0; i < n; i += 1) {
      await edits.nth(i).click();
      const d = dialog(page);
      await d.getByLabel('Date').fill(i === 0 ? day(-1) : day(0));
      await d.getByRole('button', { name: 'Save' }).click();
      await d.waitFor({ state: 'detached' });
    }
    const publishSheet = page.getByRole('button', { name: 'Publish date sheet' });
    if (await publishSheet.count()) {
      await publishSheet.click();
      await dialog(page).getByRole('button', { name: /Publish/ }).click();
      await toast(page, 'Date sheet published');
    }
    await shot(page, 'exam-scheduled');
    const alreadyLocked = (await page.getByText('All sections locked').count()) > 0;
    await page.context().close();

    // Each subject teacher enters marks for Class 5 · A; the class teacher locks the section.
    for (const [phone, subject, marks] of alreadyLocked ? [] : [
      [state.teacher, 'Mathematics', ['42', '18']],
      [state.teacher2, 'English', ['38', '29']],
    ]) {
      const t = await open('mobile');
      await login(t, `+91${phone}`, 'teacher');
      await go(t, '/teacher/marks');
      await shot(t, `teacher-marks-${subject}`);
      await t.getByRole('link', { name: new RegExp(subject) }).first().click();
      await t.waitForURL(/\/teacher\/marks\/[0-9a-f-]{36}/);
      await t.getByLabel('Anya Rao marks').fill(marks[0]);
      await t.getByLabel('Bala Rao marks').fill(marks[1]);
      await t.getByRole('button', { name: /^Save \d change/ }).click();
      await t.waitForLoadState('networkidle');
      await t.waitForTimeout(800);
      await shot(t, `teacher-marks-${subject}-saved`);
      await t.context().close();
    }
    if (!alreadyLocked) {
    const ct = await open('mobile');
    await login(ct, `+91${state.teacher}`, 'teacher');
    await go(ct, '/teacher/marks');
    await ct.getByRole('button', { name: 'Lock section' }).first().click();
    await dialog(ct).getByRole('button', { name: 'Lock section' }).click();
    await toast(ct, 'locked');
    await ct.context().close();
    }

    // The office generates report cards and publishes results; the parent opens Bala's card.
    const a = await open();
    await login(a, `+91${state.admin}`, 'admin');
    await go(a, state.examUrl);
    await a.getByRole('button', { name: /Generate report cards|Regenerate/ }).click();
    await toast(a, 'report cards generated');
    // Only the principal approves and publishes; the office sees that it is waiting for them.
    await a.getByText('Ready for the principal').waitFor();
    await a.context().close();
    const pr = await open();
    await login(pr, `+91${state.principal}`, 'admin');
    await go(pr, state.examUrl);
    await pr.getByRole('button', { name: 'Publish results' }).click();
    await dialog(pr).getByRole('button', { name: /Publish/ }).click();
    await toast(pr, 'Results published');
    await shot(pr, 'exam-published');
    await pr.context().close();

    const p = await open('mobile');
    await login(p, `+91${state.parent}`, 'parent');
    await p.getByRole('tablist', { name: 'Choose child' }).getByRole('tab', { name: /Bala/ }).click();
    await go(p, '/parent/results');
    await p.getByText('Unit Test 1').first().click();
    await p.waitForURL(/\/parent\/results\/[0-9a-f-]{36}/);
    await p.getByText('Mathematics').first().waitFor();
    await shot(p, 'parent-report-card');
    await p.context().close();
  },

  async timetable() {
    // Next Monday, so the leave and the cover are in the future whatever day this runs.
    const now = new Date();
    const monday = new Date(now.getTime() + (((8 - now.getDay()) % 7) || 7) * 86400000).toISOString().slice(0, 10);
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await go(page, '/admin/timetable');
    await page.getByRole('tab', { name: 'Bell schedule' }).click();
    const labels = page.getByRole('textbox', { name: 'Label' });
    await page.getByText(/Bell schedule/).nth(1).waitFor();
    await page.waitForTimeout(800);
    if (!(await labels.count())) {
      for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: '40-min period' }).click();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await toast(page, 'Bell schedule saved');
    }
    await page.getByRole('tab', { name: 'Timetables' }).click();
    await page.getByText('Period 1').first().waitFor();
    // Monday: Maths with Meena in period 1, English with Kiran in period 2.
    for (const [period, subject, teacher] of [
      ['Period 1', 'Mathematics', 'Meena Teacher'],
      ['Period 2', 'English', 'Kiran Teacher'],
    ]) {
      const cell = page.locator('tr', { hasText: period }).locator('td').nth(1).getByRole('button');
      if ((await cell.innerText()).includes(subject)) continue;
      await cell.click();
      const d = dialog(page);
      await d.getByLabel('Subject').selectOption({ label: subject });
      const sel = d.getByLabel('Teacher');
      await sel.selectOption(await sel.locator('option', { hasText: teacher }).first().getAttribute('value'));
      await d.getByRole('button', { name: 'Done' }).click();
    }
    const saveTt = page.getByRole('button', { name: 'Save timetable' });
    if (await saveTt.isEnabled()) {
      await saveTt.click();
      await toast(page, 'Timetable saved');
    }
    await shot(page, 'timetable');
    await page.context().close();

    // Meena applies for leave on Monday; the principal approves it.
    const t = await open('mobile');
    await login(t, `+91${state.teacher}`, 'teacher');
    await go(t, '/teacher/timetable');
    await shot(t, 'teacher-timetable');
    await go(t, '/teacher/leave');
    if (!(await t.getByText(/Pending|Approved/).count())) {
      await t.getByRole('button', { name: 'Apply' }).click();
      const d = dialog(t);
      await d.getByLabel('From', { exact: true }).fill(monday);
      await d.getByLabel('To', { exact: true }).fill(monday);
      await d.getByLabel('Reason').fill('Family function');
      await d.getByRole('button', { name: 'Apply' }).click();
      await d.waitFor({ state: 'detached' });
    }
    await shot(t, 'teacher-leave');
    await t.context().close();

    const pr = await open();
    await login(pr, `+91${state.principal}`, 'admin');
    await go(pr, '/admin/staff-attendance?tab=leave');
    const approve = pr.getByRole('button', { name: 'Approve' });
    if (await approve.count()) {
      await approve.first().click();
      await dialog(pr).getByRole('button', { name: 'Approve' }).click();
      await pr.getByText('Nothing waiting for approval').waitFor();
    }
    // Cover for Monday: Kiran is free in period 1 and takes Meena's Maths.
    await go(pr, `/admin/timetable?tab=cover&date=${monday}`);
    await pr.getByText('Meena Teacher').first().waitFor();
    const suggestion = pr.getByRole('button', { name: /Kiran Teacher/ });
    if (await suggestion.count()) await suggestion.first().click();
    await pr.getByText(/1 of 1 periods? covered/).waitFor();
    await shot(pr, 'cover');
    await pr.context().close();
  },

  async campus() {
    const ptmDay = new Date(Date.now() + 9 * 86400000);
    if (ptmDay.getDay() === 0) ptmDay.setDate(ptmDay.getDate() + 1); // not a Sunday
    const date = ptmDay.toISOString().slice(0, 10);
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    // PTM: a calendar event of type PTM, then slots for Meena; the parent books one.
    await go(page, '/admin/ptm');
    if (await page.getByText('No PTM scheduled').count()) {
      await go(page, '/admin/calendar');
      await page.getByRole('button', { name: 'Add holiday or event' }).click();
      const d = dialog(page);
      await d.getByRole('button', { name: 'PTM', exact: true }).click();
      await d.getByLabel('Title').fill('Term 1 PTM');
      await d.getByLabel('From', { exact: true }).fill(date);
      await d.getByLabel('To', { exact: true }).fill(date);
      await d.getByRole('button', { name: /Add and notify|Send for approval/ }).click();
      await d.waitFor({ state: 'detached' });
      await go(page, '/admin/ptm');
    }
    await page.getByRole('button', { name: /Term 1 PTM/ }).first().click();
    if (await page.getByText('No slots yet').count()) {
      await page.getByRole('button', { name: 'Open slots' }).click();
      const d = dialog(page);
      // Everyone starts ticked: clear them, then pick just Meena.
      await d.getByRole('checkbox', { name: /Meena Teacher/ }).waitFor();
      await d.getByRole('button', { name: 'None' }).click();
      if (await d.getByRole('checkbox', { checked: true }).count()) throw new Error('None left teachers ticked');
      await d.getByRole('checkbox', { name: /Meena Teacher/ }).check();
      await d.getByLabel('From', { exact: true }).fill('10:00');
      await d.getByLabel('To', { exact: true }).fill('11:00');
      await d.getByRole('button', { name: 'Open slots' }).click();
      await d.waitFor({ state: 'detached' });
    }
    await shot(page, 'ptm-admin');

    // Gate: a visitor signs in and out.
    await go(page, '/admin/gate');
    await page.getByLabel('Visitor name').fill('Courier Ramu');
    await page.getByLabel('Phone').fill('+919812345678');
    await page.getByLabel('To meet').fill('Office');
    await page.getByLabel('Purpose').fill('Delivery');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByText('Courier Ramu').first().waitFor();
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await page.waitForLoadState('networkidle');
    await shot(page, 'gate');
    await page.context().close();

    const p = await open('mobile');
    await login(p, `+91${state.parent}`, 'parent');
    await p.getByRole('tablist', { name: 'Choose child' }).getByRole('tab', { name: /Anya/ }).click();
    await go(p, '/parent/ptm');
    if (!(await p.getByRole('button', { name: /Cancel/ }).count())) {
      await p.getByRole('button', { name: '10:00' }).first().click();
      await dialog(p).getByLabel(/discuss/).fill('Maths progress');
      await dialog(p).getByRole('button', { name: 'Book slot' }).click();
      await dialog(p).waitFor({ state: 'detached' });
    }
    await p.getByText('Maths progress').waitFor();
    await shot(p, 'parent-ptm');
    await p.context().close();

    // The teacher sees the booking in their PTM list.
    const t = await open('mobile');
    await login(t, `+91${state.teacher}`, 'teacher');
    await go(t, '/teacher/ptm');
    await t.getByText('Anya Rao').first().waitFor();
    await shot(t, 'teacher-ptm');
    await t.context().close();
  },

  // Year end: Class 6 exists, next year is created, Anya moves up and Bala repeats. Run last: it
  // fills next year's sections (the current year stays current, so the other steps still work).
  async promotion() {
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await go(page, '/admin/classes');
    if (!(await page.getByText('Class 6').count())) {
      await page.getByRole('button', { name: 'New class' }).click();
      const d = dialog(page);
      await d.getByLabel('Name').fill('Class 6');
      await d.getByLabel('Level').fill('6');
      await d.getByRole('button', { name: 'Create' }).click();
      await d.waitFor({ state: 'detached' });
    }
    await go(page, '/admin/years');
    if (!(await page.getByText('2027–28').count())) {
      await page.getByRole('button', { name: 'New year' }).click();
      const d = dialog(page);
      await d.getByLabel('Name').fill('2027–28');
      await d.getByLabel('Starts').fill('2027-04-01');
      await d.getByLabel('Ends').fill('2028-03-31');
      await d.getByRole('button', { name: 'Create' }).click();
      await toast(page, 'Academic year created');
    }
    await page.getByRole('button', { name: /Promote students into this year/ }).click();
    const d = dialog(page);
    await d.getByText(/Class 5/).first().waitFor();
    await shot(page, 'promotion-plan');
    const promote = d.getByRole('button', { name: /^Promote \d/ });
    if (await promote.isEnabled()) {
      await d.getByPlaceholder('Search a student to add').fill('Bala');
      await d.getByRole('button', { name: /Bala Rao/ }).first().click();
      await d.getByRole('button', { name: 'Promote 1, hold back 1' }).click();
      await page.getByText(/^Promote 1 student into /).waitFor();
      await page.getByRole('button', { name: 'Promote', exact: true }).click();
      await d.getByText('Repeating').waitFor();
      await shot(page, 'promotion-done');
    }
    await page.context().close();
  },

  // Deleting, removing or cancelling always asks first, and backing out changes nothing.
  async confirmations() {
    const page = await open();
    await login(page, `+91${state.admin}`, 'admin');
    await go(page, '/admin/calendar?month=2026-12');
    await page.getByText('Christmas').first().hover();
    await page.getByRole('button', { name: 'Delete Christmas' }).click();
    let d = dialog(page);
    await d.getByText('Delete “Christmas”?').waitFor();
    await shot(page, 'confirm-delete-event');
    await d.getByRole('button', { name: 'Cancel' }).click();
    await d.waitFor({ state: 'detached' });
    await go(page, '/admin/calendar?month=2026-12');
    await page.getByText('Christmas').first().waitFor();

    await go(page, '/admin/access');
    await page.getByRole('button', { name: /^Remove / }).first().click();
    d = dialog(page);
    await d.getByText(/^Remove the .* role from /).waitFor();
    await shot(page, 'confirm-remove-role');
    await page.keyboard.press('Escape');
    await d.waitFor({ state: 'detached' });

    // From a dropdown menu: the menu closes and the dialog stays open.
    await go(page, '/admin/students');
    await page.getByText('Anya Rao').first().click();
    await page.waitForURL(/\/admin\/students\/[0-9a-f-]{36}/);
    await page.getByRole('button', { name: /Add guardian|guardian/i }).first().waitFor().catch(() => {});
    const opts = page.getByRole('button', { name: /^Options for / });
    if (await opts.count()) {
      await opts.first().click();
      const remove = page.getByRole('menuitem', { name: 'Remove' });
      if (await remove.count()) {
        await remove.click();
        d = dialog(page);
        await d.getByText(/as a guardian\?/).waitFor();
        await d.getByRole('button', { name: 'Cancel' }).click();
      }
    }

    // Marking a student as left asks first; backing out keeps the edit sheet open and the student active.
    await page.keyboard.press('Escape').catch(() => {});
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Status').selectOption('left');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Mark Anya Rao as left?').waitFor();
    await shot(page, 'confirm-student-left');
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await page.getByText('Mark Anya Rao as left?').waitFor({ state: 'detached' });
    await page.getByLabel('Status').waitFor();

    // Sending a circular asks first, on top of the compose dialog; backing out keeps the draft open.
    await go(page, '/admin/circulars');
    await page.getByRole('button', { name: 'New circular' }).click();
    d = dialog(page);
    await d.getByLabel('Title').fill('Sports day kit');
    await d.getByLabel('Message').fill('Please send white shoes on Friday.');
    await d.getByRole('button', { name: 'Publish' }).click();
    await page.getByText('Send “Sports day kit” now?').waitFor();
    await shot(page, 'confirm-send-circular');
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await page.getByText('Send “Sports day kit” now?').waitFor({ state: 'detached' });
    await d.getByLabel('Title').waitFor();
    await page.context().close();
  },

  // A second new school using the shortcuts: the setup guide, quick setup for classes, fees that
  // lead straight into invoicing, and reminding class teachers about unmarked attendance.
  async quickstart() {
    state.quick ??= { subdomain: `q-${state.run}`, school: `Quick Start School ${state.run}`, admin: `75${state.run}01` };
    const q = state.quick;
    if (!q.onboarded) {
      const p = await open();
      await login(p, '+919000000001', 'platform');
      await p.getByRole('button', { name: 'Onboard institute' }).click();
      const d = dialog(p);
      const names = d.getByLabel('Name');
      await names.nth(0).fill(`Quick Trust ${state.run}`);
      await names.nth(1).fill(q.school);
      await d.getByLabel('Board').fill('CBSE');
      await d.getByLabel('Subdomain').fill(q.subdomain);
      await names.nth(2).fill('Ravi Office');
      await d.getByLabel('Mobile').fill(q.admin);
      await d.getByRole('button', { name: 'Create institute' }).click();
      await toast(p, 'Institute created');
      await p.context().close();
      q.onboarded = true;
      save();
    }

    const page = await open();
    await login(page, `+91${q.admin}`, 'admin');
    await page.getByText('Get your school ready').waitFor();
    await shot(page, 'quick-guide');
    await page.getByRole('link', { name: /Set the current academic year/ }).click();
    await page.waitForURL(/\/admin\/years/);
    await page.getByRole('heading', { name: 'Academic years' }).waitFor();
    await page.waitForLoadState('networkidle');
    if (await page.getByRole('button', { name: 'Create this year' }).count()) {
      await page.getByRole('button', { name: 'Create this year' }).click();
      await dialog(page).getByRole('button', { name: 'Create' }).click();
      await toast(page, 'set as current');
    }
    await go(page, '/admin');

    // The guide's classes step opens quick setup on an empty Classes page.
    await page.getByRole('link', { name: /sections and subjects/ }).click();
    await page.waitForURL(/\/admin\/classes/);
    if (!(await page.getByRole('heading', { name: 'Class 10', exact: true }).count())) {
      const d = dialog(page);
      await d.getByText('Quick setup').first().waitFor();
      await d.getByLabel('Other subjects').fill('Telugu');
      await shot(page, 'quick-setup');
      await d.getByRole('button', { name: 'Set up' }).click();
      await toast(page, 'Added 10 classes, 20 sections');
    }
    await page.getByRole('heading', { name: 'Class 10', exact: true }).waitFor();
    // Primary classes study EVS, upper classes Science; Telugu goes to all.
    const c3 = page.locator('div.shadow-card').filter({ has: page.getByRole('heading', { name: 'Class 3', exact: true }) });
    const has = async (name) => (await c3.getByText(name, { exact: true }).count()) > 0;
    if (!(await has('EVS')) || (await has('Science')) || !(await has('Telugu'))) throw new Error('Class 3 should have EVS and Telugu but not Science');
    const c8 = page.locator('div.shadow-card').filter({ has: page.getByRole('heading', { name: 'Class 8', exact: true }) });
    if ((await c8.getByText('EVS', { exact: true }).count()) || !(await c8.getByText('Social Science', { exact: true }).count())) throw new Error('Class 8 should have Social Science but not EVS');
    await shot(page, 'quick-classes');

    // A new fee structure leads straight into raising its invoices.
    await go(page, '/admin/fees?tab=structures');
    await page.getByText(/No fee structures yet|per student/).first().waitFor();
    if (!(await page.getByText(/per student/).count())) {
      const heads = page.getByRole('textbox', { name: 'Head' });
      if (!(await heads.count())) await page.getByRole('button', { name: 'Head', exact: true }).click();
      if (!(await heads.first().inputValue())) {
        await heads.first().fill('Tuition');
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await toast(page, 'Fee heads saved');
      }
      await page.getByRole('button', { name: 'New structure' }).click();
      const d = dialog(page);
      await d.getByRole('textbox', { name: 'Amount' }).first().fill('9000');
      await d.getByRole('button', { name: /Save/ }).click();
      await page.getByText(/^Assign “.*” to every student of /).waitFor();
      await shot(page, 'quick-fees-assign');
      await dialog(page).getByRole('button', { name: 'Later' }).click();
    }

    // Unmarked attendance: remind the class teachers (none assigned yet, so the office is told).
    await go(page, '/admin');
    const remind = page.getByRole('button', { name: 'Remind' });
    if (await remind.count()) {
      await remind.click();
      await page.getByRole('button', { name: 'Send reminders' }).click();
      await toast(page, 'No class teacher yet for');
      await shot(page, 'quick-remind');
    }
    await page.context().close();

    // Approved leave still ahead links to arranging cover (the first school's principal).
    const pr = await open();
    await login(pr, `+91${state.principal}`, 'admin');
    await go(pr, '/admin/staff-attendance?tab=leave');
    const status = pr.getByLabel('Status');
    if (await status.count()) await status.selectOption('');
    const arrange = pr.getByRole('link', { name: 'Arrange cover' }).first();
    await arrange.click();
    await pr.waitForURL(/\/admin\/timetable\?tab=cover&date=/);
    await pr.getByText(/covered|cover/i).first().waitFor();
    await shot(pr, 'quick-arrange-cover');
    await pr.context().close();
  },

  async parent() {
    const page = await open('mobile');
    await login(page, `+91${state.parent}`, 'parent');
    await shot(page, 'parent-home');
    // Both siblings are under one login.
    const tabs = page.getByRole('tablist', { name: 'Choose child' });
    await tabs.getByRole('tab', { name: /Bala/ }).click();
    await page.waitForLoadState('networkidle');
    await go(page, '/parent/attendance');
    await page.getByText(/absent/i).first().waitFor();
    await shot(page, 'parent-attendance-bala');
    await go(page, '/parent/homework');
    await page.getByText('Exercise 4.1').first().waitFor();
    await shot(page, 'parent-homework');
    await go(page, '/parent/notices');
    await page.getByText('Annual day consent').first().click();
    const agree = page.getByRole('button', { name: /I agree/ });
    await agree.click();
    await page.getByText(/agreed/i).first().waitFor();
    await shot(page, 'parent-notice-agreed');
    await page.context().close();
  },
};

// ---------------------------------------------------------------------------------------------

const order = Object.keys(steps);
const chosen = args.filter((a) => a !== 'fresh');
for (const name of chosen.length ? chosen : order) {
  current = name;
  const t0 = Date.now();
  try {
    await steps[name]();
    console.log(`ok   ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (e) {
    console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ')}`);
    for (const p of pages) if (!p.isClosed()) await p.screenshot({ path: `screenshots/e2e/FAIL-${name}-${pages.indexOf(p)}.png`, fullPage: true }).catch(() => {});
    issues.push(`[${name}] FAILED: ${e.message.split('\n')[0]}`);
    break;
  }
  save();
}
await browser.close();
console.log(issues.length ? `\n${issues.length} issue(s):\n${issues.join('\n')}` : '\nno issues');
console.log(`state: ${JSON.stringify(state)}`);
