# Education ERP

Multi-tenant ERP for schools, coaching centres and colleges (see `Education_ERP_BRD.pdf`).
The API covers the BRD's MVP scope (section 4.1); `apps/web` holds the office portal and the
teacher and parent apps.

## Stack

| Part | Choice |
|---|---|
| Language | TypeScript 6 (ES modules) everywhere |
| API | NestJS 12, modular monolith (`apps/api`) |
| Database | PostgreSQL 15+ with row-level security, Drizzle ORM (`packages/db`) |
| Shared code | Permission catalogue, vertical packs, zod request schemas (`packages/shared`) |
| Tests | Vitest + Supertest against a real `erp_test` database |
| Jobs | Queue tables in Postgres claimed with `SKIP LOCKED` (no Redis); worker runs in the API process |
| Messaging | WhatsApp Cloud API (`WHATSAPP_PROVIDER=meta`) or console; SMS fallback; signed status webhooks |
| Files | Local disk in development (`FILE_STORAGE_DIR`), behind a `FileStorage` interface for S3 |

## First-time setup (Windows, no Docker)

Requires Node 24+ and PostgreSQL 15+ (its `bin` folder on `PATH`). pnpm runs through
`corepack`, which ships with Node, so nothing is installed globally.

```powershell
corepack pnpm install
copy .env.example .env        # then set JWT_SECRET to a long random string
corepack pnpm pg:start        # project-only Postgres on localhost:5433 (data in %LOCALAPPDATA%\erp-dev)
corepack pnpm db:setup        # creates database + roles, runs migrations, syncs permissions/plans
corepack pnpm db:seed         # optional: demo school with one user per role
corepack pnpm dev             # API on http://localhost:3000, rebuilds on save
corepack pnpm dev:web         # web apps on http://localhost:3001 (second terminal)
corepack pnpm test            # recreates erp_test and runs the e2e suite
```

**Using your installed PostgreSQL service instead.** If you'd rather not run a second server,
point `.env` at the PostgreSQL Windows service: set `ADMIN_DATABASE_URL` to
`postgres://postgres:<your password>@localhost:5432/postgres` and change the port in the other
two URLs to 5432, then run `db:setup`. A Windows service starts with the machine and is the most
reliable option for daily work.

Signing in with the demo data: `POST /auth/otp/request {"phone":"+919000000002"}`; the code is
printed in the API log (`SMS_PROVIDER=console`). Then `POST /auth/otp/verify`, and send
`Authorization: Bearer <accessToken>` plus `X-Institute-Id: <id from GET /me>` on institute routes.

## Web apps (`apps/web`)

One Next.js app with three experiences, chosen after sign-in from the person's roles:

| Path | For | Highlights |
|---|---|---|
| `/admin` | Office, principal, management | Live dashboard, students (admission, Excel import, profiles), staff, classes and assignments, attendance register, calendar with approvals, circulars with read/agree tracking, message log and automations, report downloads, settings |
| `/teacher` | Teachers (mobile-first) | Today view, one-tap attendance that works offline and syncs later, posting homework with photo or voice note, reviewing completion, notices |
| `/parent` | Parents (mobile-first) | All children under one login, attendance calendar, homework with teacher feedback, notices with "I agree", study material, school calendar |

The browser calls `/api/*` on the web origin and Next forwards to the API (`API_URL`, default
`http://localhost:3000`), so no CORS setup is needed. In development the API returns the sign-in
code (`devCode`) because no SMS is sent; the sign-in page fills it in. The teacher and parent apps
are installable web apps (manifest included) and can later be wrapped for the Play Store.

Visual checks: `node scripts/screenshots.mjs <phone> <admin|teacher|parent> <routes>` in `apps/web`
captures desktop and phone screenshots; `scripts/demo-activity.mjs` adds a week of demo activity and
`scripts/demo-exams.mjs` a published unit test plus a mid-term in marks entry; `scripts/demo-timetable.mjs` a bell
schedule, timetables, an approved leave and a substitution; `scripts/demo-curriculum.mjs` syllabus plans with progress; `scripts/demo-fees.mjs` a fee structure, invoices and payments
(adds the accountant login +919000000008); `scripts/demo-campus.mjs` a PTM with slots, gate entries, a birthday and a
student login (+919000000009).

## Push notifications

The teacher and parent apps are installable web apps, and once installed they receive Web Push
on Android (Chrome) and desktop browsers without an app store. Generate a key pair with
`node apps/api/scripts/vapid-keys.mjs`, put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
`VAPID_SUBJECT` in `.env`, and the apps show a one-time "Turn on notifications" card. Every message
the notification engine sends (absence alerts, homework digests, notices, results, receipts, leave
decisions, substitutions) also goes to the person's subscribed devices, and tapping it opens the
right page. Push is an extra channel: WhatsApp and SMS behave as before. iOS needs the app added to
the Home Screen (Safari 16.4+); subscriptions a browser drops are forgotten automatically.

## Online fee payment

`PAYMENT_PROVIDER=console` (default) simulates the gateway so the parent app's "Pay online" works in
development and tests. Set `PAYMENT_PROVIDER=razorpay` with `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and
`RAZORPAY_WEBHOOK_SECRET` for real payments; point the Razorpay webhook at `/payments/webhooks/razorpay`.
Every online payment lands as a receipt the same way a counter payment does.

## AI assistant

Set `ANTHROPIC_API_KEY` in `.env` (and optionally `AI_MODEL`, default `claude-opus-5-5`) to turn on the
assistant. Without a key every AI route reports `enabled: false` and the buttons stay hidden. The office
copilot ("Ask", Ctrl+/ on the portal) answers from live data through read-only tools, each gated by the
asker's permissions; report-card remarks and circulars get three drafts the teacher or office edits. Tests
run against a scripted stand-in, never the real API.

## Commands

| Command | Does |
|---|---|
| `pg:start` / `pg:stop` / `pg:status` | Manage the project-only Postgres server |
| `db:setup` | Idempotent: database, roles, migrations, catalogues. Safe on every deploy |
| `db:generate` | Generate a migration after editing `packages/db/src/schema` |
| `db:seed` | Demo school: admin, principal, class teacher, three students and two parents |
| `build`, `typecheck`, `test`, `dev` | As named |

### Browser tests

With the API and the web app running, two scripts in `apps/web` drive the real UI in Edge
(`playwright-core`) and report page errors, console errors and failed API calls:

- `node scripts/crawl.mjs [phone ...]` signs in as each demo user, opens every page reachable from
  the menus (one per route pattern) and clicks every tab. Add `<phone>:<admin|teacher|parent>` to
  crawl as any other user.
- `node scripts/e2e-flows.mjs fresh` runs the user journeys on a brand-new institute: onboarding,
  academic year, classes, staff, admissions, attendance, homework, circulars and holidays, fees
  (counter and online), exams through to published report cards, timetable with leave and cover,
  PTM booking, the gate register and year-end promotion. Without `fresh` it reuses the last
  institute; name steps (`node scripts/e2e-flows.mjs fees exams`) to run only those. Screenshots
  go to `apps/web/screenshots/e2e`.

## Deploying

The API is a single Node process; the web app is a Next.js server. One small VM (2 vCPU, 4 GB) runs
both for a few schools; move Postgres to a managed service (RDS, Neon, Supabase) as you grow.

1. **Build**: `corepack pnpm install --frozen-lockfile && corepack pnpm build && corepack pnpm build:web`.
2. **Database**: create the two roles once with `node packages/db/dist/cli/setup.js` against
   `ADMIN_DATABASE_URL`; re-run it on every deploy to apply migrations. Nightly
   `node scripts/backup.mjs --keep 14` writes `pg_dump` archives and prunes old ones.
3. **Environment** (`.env` from `.env.example`): `NODE_ENV=production`, a long `JWT_SECRET`,
   `SMS_PROVIDER=msg91` with its DLT template ids (the console sender is refused in production),
   `WHATSAPP_PROVIDER=meta` with the Cloud API token, `FILE_STORAGE=s3` with bucket credentials,
   `PAYMENT_PROVIDER=razorpay`, `PUBLIC_APP_URL=https://app.yourschool.in`, `TRUST_PROXY=true`.
4. **Run** both under a supervisor (systemd or pm2): `node apps/api/dist/main.js` on :3000 and
   `npx next start --port 3001` in `apps/web` with `API_URL=http://127.0.0.1:3000`.
5. **Reverse proxy** (nginx or Caddy) terminates HTTPS and forwards `/` to :3001; the web app proxies
   `/api/*` to the API itself, so only one hostname is needed. Point Meta's WhatsApp webhook at
   `/api/webhooks/whatsapp` and Razorpay's at `/api/payments/webhooks/razorpay`.
6. **Health**: `GET /health` says the process is up; `GET /ready` also checks the database and is the
   one for load balancers. Security headers (helmet) and per-IP rate limits (600/min, 30/min on
   sign-in) are on by default; the limiter is in-process, so put a shared one in front when the API runs
   on more than one machine.

## How tenancy and access work

- **Two database roles.** `erp_app` has row-level security enforced and serves every
  institute-scoped request. `erp_system` bypasses RLS and is used only for sign-in, tenant
  provisioning and global identity lookups (`SYSTEM_DB` in the API).
- **Tenant context per transaction.** `TenantDb.run()` opens a transaction and sets
  `app.institute_id` / `app.user_id`; every policy compares against those. With nothing set, no
  rows are visible.
- **Request flow.** The global `AuthGuard` verifies the JWT and that the session is still live,
  checks membership of the institute named in `X-Institute-Id`, loads that institute's
  permissions and enforces `@RequirePermissions(...)`.
- **One identity, many roles (USR-01).** `users` is global; `user_roles` links a person to roles
  per institute. A parent at one school can teach at another with the same phone number.
- **Audit.** `AuditService.record(tx, ...)` writes in the same transaction as the change. The
  audit table is append-only for both database roles.

### Checklist for every new tenant table

1. `institute_id uuid not null` referencing `institutes`.
2. References to other tenant tables use a composite key `(id, institute_id)`, because
   foreign-key checks bypass RLS (see `user_roles_role_fk`).
3. In a custom migration: `ENABLE ROW LEVEL SECURITY`, a `tenant_isolation` policy, and
   explicit grants to `erp_app` (column-level `UPDATE` grants for sensitive columns).
4. A test in `tenancy.e2e.test.ts` fails if any table with `institute_id` lacks RLS or a policy.

### Parents and students ("own" access)

Parent and student roles carry no institute-wide permissions. Everything they see comes from
`/family/...` and `/inbox` routes, which resolve the caller's own guardian link
(`FamilyService.child`) and answer 404 for anyone else's child.

### Notifications

Services call `NotificationsService.emit(tx, type, payload)` inside their transaction (an
outbox). The worker (`NotificationEngine.runOnce`) applies the institute's automation rules,
resolves recipients inside that institute's RLS context, picks WhatsApp (opted-in guardians)
or SMS, schedules digests at the institute's local digest time, retries with backoff, falls back
to SMS, and enforces the plan's monthly WhatsApp quota. Meta templates must be approved under
the names in `packages/shared/src/notifications.ts`.

## What's built: BRD MVP (section 4.1)

| Step | BRD | Main routes |
|---|---|---|
| 1 Foundation | PLT-01..04, CFG-01/02/05, USR-01..08, CAL-01 | `/auth/*`, `/me`, `/platform/*`, `/institute`, `/roles`, `/users`, `/academic-years`, `/audit-logs` |
| 2 Staff, academic structure | STF-01/02/04, ACA-01/02 | `/staff`, `/classes`, `/subjects`, `/sections`, `/me/teaching` |
| 3 Students, guardians | STU-02..05, CFG-07, USR-04/05 | `/students`, `/students/import`, `/family/children` |
| 4 Holidays, events | CAL-02..06 | `/calendar/events`, `/calendar/events/day-status`, `/family/calendar` |
| 5 Attendance | ATT-01..05, 07, 08, BR-01..04 | `/attendance/sections/:id`, `/attendance/reports/*`, `/family/children/:id/attendance` |
| 6 Notification engine | COM-02, 04, 08, PLT-04, ATT-04, BR-11/12 | `/messages`, `/automation-rules`, `/webhooks/whatsapp`, `/platform/usage` |
| 7 Homework, files | HW-01..03, 05, BR-10, §16 signed links | `/homework`, `/files`, `/family/children/:id/homework` |
| 8 Learning materials | MAT-01, 02, 04 | `/materials`, `/family/children/:id/materials` |
| 9 Circulars | COM-01, 03 | `/circulars`, `/inbox` |
| 10 Dashboards, reports | RPT-01, 02, ATT-08 | `/dashboards/*`, `/reports/*?format=csv\|xlsx`, `/family/children/:id/summary` |
| 11 Exams, marks, report cards (V1) | EX-01..04, MK-01..05, BR-07 | `/exams`, `/exams/papers/:id/marks`, `/exams/:id/report-cards`, `/report-cards/:id`, `/family/children/:id/report-cards` |
| 12 Timetable, staff attendance, leave, substitutions (V1) | ACA-03/04, M09 | `/timetable/*`, `/me/timetable`, `/staff-attendance`, `/leave/*`, `/me/leave`, `/family/children/:id/timetable` |
| 13 Curriculum and syllabus tracking (V1) | M10 | `/curriculum/overview`, `/curriculum/classes/:id/subjects/:id`, `/curriculum/sections/:id`, `/family/children/:id/syllabus` |
| 14 Fees (V1) | M16 | `/fees/heads`, `/fees/structures`, `/fees/invoices`, `/fees/invoices/:id/payments`, `/fees/summary`, `/fees/defaulters`, `/fees/reminders`, `/family/children/:id/fees` |
| 15 Campus: PTM slots, gate register, birthdays, office checklist, student logins | product doc, USR-06 | `/ptm/*`, `/me/ptm`, `/gate`, `/dashboards/office-checklist`, `/students/:id/login`, `/family/children/:id/ptm` |
| 16 AI assistant (M19) | BRD §AI | `/ai/status`, `/ai/ask` (office copilot over live data), `/ai/remarks/:cardId`, `/ai/circular-draft` |
| 17 PDFs and online fee payment | report cards, receipts; Razorpay or a console stand-in | `/report-cards/:id/pdf`, `/fees/receipts/:id/pdf` and the family equivalents |
| 18 Academic years and year-end promotion | CAL-01, ACA-05 | `/academic-years`, `/academic-years/:id/promotion-plan`, `/academic-years/:id/promote` |

Also built: Web Push in the installed apps, period-wise attendance from the teacher's day view,
and report cards and receipts as PDF.

### Not built yet

- Native app-store packaging of the teacher and parent apps (they run as installable web apps with push today).
