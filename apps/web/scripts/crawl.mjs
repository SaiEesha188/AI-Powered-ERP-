// End-to-end smoke crawl: signs in as each demo user, follows every in-app link (one page per
// route pattern), clicks every tab, and reports page errors, console errors and failed API calls.
// Usage: API_LOG=<api log file> node scripts/crawl.mjs [phone ...]
// Needs the API (:3000) and the web app (:3001) running with the demo data loaded.
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const API = 'http://localhost:3000';
const WEB = 'http://localhost:3001';
const PROXY = `${WEB}/api`; // the browser reaches the API through the web app's /api rewrite
const log = process.env.API_LOG;
const SHOTS = process.env.SHOTS === '1';

const USERS = [
  { phone: '+919000000002', who: 'office-admin', experience: 'admin', start: '/admin', size: 'desktop' },
  { phone: '+919000000003', who: 'principal', experience: 'admin', start: '/admin', size: 'desktop' },
  { phone: '+919000000008', who: 'accountant', experience: 'admin', start: '/admin', size: 'desktop' },
  { phone: '+919000000004', who: 'teacher-ravi', experience: 'teacher', start: '/teacher', size: 'mobile' },
  { phone: '+919000000007', who: 'teacher-priya', experience: 'teacher', start: '/teacher', size: 'mobile' },
  { phone: '+919000000005', who: 'parent-two-kids', experience: 'parent', start: '/parent', size: 'mobile' },
  { phone: '+919000000006', who: 'parent-rohan', experience: 'parent', start: '/parent', size: 'mobile' },
  { phone: '+919000000009', who: 'student-isha', experience: 'parent', start: '/parent', size: 'mobile' },
  { phone: '+919000000001', who: 'platform', experience: 'platform', start: '/platform', size: 'desktop' },
];

const only = process.argv.slice(2);
// Extra users as <phone>:<experience>, e.g. +917000000001:admin
const extra = only.filter((a) => a.includes(':')).map((a) => { const [phone, experience] = a.split(':'); return { phone, who: phone, experience, start: `/${experience}`, size: experience === 'admin' || experience === 'platform' ? 'desktop' : 'mobile' }; });
const users = only.length ? [...USERS.filter((u) => only.includes(u.phone) || only.includes(u.who)), ...extra] : USERS;

async function post(path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function signIn(u) {
  const req = await post('/auth/otp/request', { phone: u.phone });
  let code = req.devCode;
  if (!code) {
    await new Promise((r) => setTimeout(r, 400));
    const codes = [...readFileSync(log, 'utf8').matchAll(new RegExp(`OTP for \\${u.phone}: (\\d{6})`, 'g'))];
    code = codes.at(-1)?.[1];
  }
  if (!code) throw new Error(`OTP not found for ${u.phone}`);
  const tokens = await post('/auth/otp/verify', { phone: u.phone, code });
  if (!tokens.accessToken) throw new Error(`login failed for ${u.phone}: ${JSON.stringify(tokens)}`);
  const me = await (await fetch(`${API}/me`, { headers: { authorization: `Bearer ${tokens.accessToken}` } })).json();
  return { ...tokens, instituteId: me.memberships[0]?.instituteId, experience: u.experience };
}

const pattern = (path) => path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, ':id').replace(/\?.*$/, '');

const viewports = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
if (SHOTS) await mkdir('screenshots/crawl', { recursive: true });
let problems = 0;

for (const u of users) {
  const session = await signIn(u);
  const context = await browser.newContext(viewports[u.size]);
  await context.addInitScript((s) => {
    localStorage.setItem('erp.session', JSON.stringify(s));
    localStorage.setItem('erp.push.dismissed', '1');
  }, session);
  const page = await context.newPage();
  let current = '';
  const issues = [];
  const add = (kind, msg) => issues.push({ route: current, kind, msg: msg.slice(0, 300) });
  page.on('pageerror', (e) => add('pageerror', e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (t.includes('Failed to load resource')) return; // reported via the response listener with the URL
    add('console', t);
  });
  page.on('response', (r) => {
    const url = r.url();
    if (!url.startsWith(PROXY) || r.status() < 400) return;
    add('api', `${r.request().method()} ${url.slice(PROXY.length)} -> ${r.status()}`);
  });
  page.on('requestfailed', (r) => {
    const url = r.url();
    if (url.startsWith(PROXY)) add('netfail', `${r.request().method()} ${url.slice(PROXY.length)} ${r.failure()?.errorText}`);
  });

  const seen = new Set();
  const queue = [u.start];
  let visited = 0;
  while (queue.length && visited < 80) {
    const path = queue.shift();
    const key = pattern(path);
    if (seen.has(key)) continue;
    seen.add(key);
    visited += 1;
    current = path;
    try {
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForTimeout(700);
    } catch (e) {
      add('nav', e.message.split('\n')[0]);
      continue;
    }
    const landed = new URL(page.url()).pathname;
    if (!landed.startsWith(u.start) && landed !== path) add('redirect', `ended on ${landed}`);
    const body = await page.locator('body').innerText().catch(() => '');
    if (/Unhandled Runtime Error|Application error|Something went wrong|Internal server error/i.test(body)) add('ui', 'error text on page');
    if (SHOTS) await page.screenshot({ path: `screenshots/crawl/${u.who}${key.replace(/[/:]+/g, '_')}.png`, fullPage: true });

    const collect = async () => {
      const hrefs = await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute('href')));
      for (const h of hrefs) {
        if (!h || h.startsWith('/api') || h.includes('/pdf')) continue;
        const p = h.split('#')[0];
        if (!p.startsWith(u.start)) continue;
        if (!seen.has(pattern(p))) queue.push(p);
      }
    };
    await collect();
    // Tabs: click each one so their queries run too.
    const tabs = page.locator('[role="tab"]');
    const n = await tabs.count();
    for (let i = 0; i < n; i += 1) {
      try {
        await tabs.nth(i).click({ timeout: 3000 });
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(300);
        await collect();
      } catch {
        /* hidden tab list (other child), ignore */
      }
    }

  }
  await context.close();
  console.log(`\n=== ${u.who} (${u.phone}): ${visited} routes`);
  console.log([...seen].join('  '));
  for (const i of issues) console.log(`  [${i.kind}] ${i.route}: ${i.msg}`);
  problems += issues.length;
}
await browser.close();
console.log(`\n${problems} issue(s)`);
