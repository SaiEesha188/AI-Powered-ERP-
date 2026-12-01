// Fees (M16): structure per class, invoices per instalment, concessions, counter payments
// with receipts, dues, reminders and the family view.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../src/common/institute.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let admin: ReturnType<TestApp['as']>;
let accountant: ReturnType<TestApp['as']>;
let heads: { id: string; name: string }[];
let structureId: string;
type Student = Awaited<ReturnType<TestApp['admitStudent']>>;
let riya: Student, kabir: Student;
let parent: ReturnType<TestApp['as']>;
let riyaTerm1: string;
let kabirTerm1: string;

const today = localDate('Asia/Kolkata');

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  admin = school.admin;
  accountant = t.as((await t.addMember(school.adminToken, school.instituteId, ['accountant'])).token, school.instituteId);
  riya = await t.admitStudent(admin, { name: 'Riya', sectionId: school.sectionA, rollNo: 1 });
  kabir = await t.admitStudent(admin, { name: 'Kabir', sectionId: school.sectionB, rollNo: 1 });
  parent = t.as((await t.login(riya.guardianPhone)).accessToken, school.instituteId);
});
afterAll(() => t.close());

describe('structures', () => {
  it('seeds fee heads and builds a class structure of dated instalments', async () => {
    heads = (await admin.get('/fees/heads').expect(200)).body;
    expect(heads.map((h) => h.name)).toEqual(['Tuition fee', 'Annual charges', 'Examination fee', 'Transport']);
    const tuition = heads[0]!.id;
    const annual = heads[1]!.id;
    const res = await admin
      .post('/fees/structures', {
        classId: school.classId,
        name: 'Class 8 fees',
        items: [
          { headId: annual, label: 'At admission', amount: 5000, dueDate: addDays(today, -40) },
          { headId: tuition, label: 'Term 1', amount: 12000, dueDate: addDays(today, -10) },
          { headId: tuition, label: 'Term 2', amount: 12000, dueDate: addDays(today, 60) },
        ],
      })
      .expect(201);
    structureId = res.body.id;
    expect(res.body.total).toBe(29000);
    expect((await admin.post('/fees/structures', { classId: school.classId, name: 'Again', items: [{ headId: tuition, label: 'x', amount: 1, dueDate: today }] })).status).toBe(409);
  });

  it('assigns the structure to the class and raises one invoice per instalment, only once', async () => {
    const res = await admin.post(`/fees/structures/${structureId}/assign`, {}).expect(201);
    expect(res.body).toMatchObject({ students: 2, assigned: 2, invoices: 6 });
    const again = await admin.post(`/fees/structures/${structureId}/assign`, {}).expect(201);
    expect(again.body).toMatchObject({ students: 2, assigned: 0, invoices: 0 });
    const list = await admin.get('/fees/invoices?status=overdue').expect(200);
    expect(list.body).toHaveLength(4);
    expect(list.body[0].number).toMatch(/^INV-\d{5}$/);
    riyaTerm1 = list.body.find((i: { studentId: string; title: string }) => i.studentId === riya.id && i.title.includes('Term 1')).id;
    kabirTerm1 = list.body.find((i: { studentId: string; title: string }) => i.studentId === kabir.id && i.title.includes('Term 1')).id;
  });

  it('applies a concession to unpaid invoices', async () => {
    const res = await admin.put(`/fees/students/${kabir.id}/concession`, { concessionPercent: 50, concessionNote: 'Staff ward' }).expect(200);
    expect(res.body.recalculated).toBe(3);
    const inv = await admin.get(`/fees/invoices/${kabirTerm1}`).expect(200);
    expect(inv.body).toMatchObject({ gross: 12000, concession: 6000, total: 6000, balance: 6000 });
  });
});

describe('payments', () => {
  it('records part and full payments with receipt numbers, and messages the family', async () => {
    const denied = await admin.post(`/fees/invoices/${riyaTerm1}/payments`, { amount: 5000, method: 'cash' });
    expect(denied.status).toBe(403);
    const tooMuch = await accountant.post(`/fees/invoices/${riyaTerm1}/payments`, { amount: 12001, method: 'cash' });
    expect(tooMuch.status).toBe(400);
    const part = await accountant.post(`/fees/invoices/${riyaTerm1}/payments`, { amount: 5000, method: 'upi', reference: 'UPI123' }).expect(201);
    expect(part.body).toMatchObject({ paid: 5000, balance: 7000, status: 'open' });
    expect(part.body.payments[0].receiptNo).toMatch(/^RCP-\d{5}$/);
    const rest = await accountant.post(`/fees/invoices/${riyaTerm1}/payments`, { amount: 7000, method: 'cash' }).expect(201);
    expect(rest.body).toMatchObject({ paid: 12000, balance: 0, status: 'paid' });
    await t.runNotifications();
    const msgs = t.whatsapp.to(riya.guardianPhone);
    expect(msgs.at(-1)?.text).toContain('received Rs 7,000');
    expect(msgs.at(-1)?.text).toContain('Balance due: Rs 0');
    expect((await accountant.post(`/fees/invoices/${riyaTerm1}/payments`, { amount: 1, method: 'cash' })).status).toBe(409);
  });

  it('cannot cancel an invoice with payments, but can cancel an untouched one', async () => {
    expect((await admin.post(`/fees/invoices/${riyaTerm1}/cancel`, {})).status).toBe(409);
    const list = await admin.get(`/fees/invoices?studentId=${riya.id}`).expect(200);
    const term2 = list.body.find((i: { title: string }) => i.title.includes('Term 2'));
    const res = await admin.post(`/fees/invoices/${term2.id}/cancel`, {}).expect(201);
    expect(res.body.status).toBe('cancelled');
  });
});

describe('dues, reminders and the family view', () => {
  it('summarises billing and collection for the office', async () => {
    const res = await admin.get('/fees/summary').expect(200);
    // Riya: 5000 + 12000 (term 2 cancelled); Kabir at 50%: 2500 + 6000 + 6000.
    expect(res.body.totals).toMatchObject({ billed: 31500, collected: 12000, outstanding: 19500, overdueInvoices: 3, overdueStudents: 2 });
    expect(res.body.byMonth[0]).toMatchObject({ month: today.slice(0, 7), amount: 12000, count: 2 });
    expect(res.body.byClass[0]).toMatchObject({ className: 'Class 8', students: 2 });
  });

  it('lists defaulters with the oldest due first and exports them', async () => {
    const res = await admin.get('/fees/defaulters').expect(200);
    expect(res.body.map((r: { name: string; overdue: number }) => `${r.name}:${r.overdue}`).sort()).toEqual(['Kabir:8500', 'Riya:5000']);
    expect(res.body[0].guardianPhone).toBeTruthy();
    const xlsx = await admin.get('/fees/defaulters?format=xlsx').expect(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
  });

  it('sends one reminder per family with overdue fees', async () => {
    const res = await admin.post('/fees/reminders', { overdueOnly: true }).expect(201);
    expect(res.body).toMatchObject({ students: 2, amount: 13500 });
    await t.runNotifications();
    const msg = t.whatsapp.to(kabir.guardianPhone).at(-1)?.text ?? '';
    expect(msg).toContain('Rs 8,500 for Kabir');
    expect(msg).toContain('/parent/fees');
  });

  it('shows a family their dues and receipts, and nobody else’s', async () => {
    const res = await parent.get(`/family/children/${riya.id}/fees`).expect(200);
    expect(res.body).toMatchObject({ outstanding: 5000, overdue: 5000 });
    expect(res.body.invoices).toHaveLength(2);
    expect(res.body.payments).toHaveLength(2);
    const receipt = await parent.get(`/family/children/${riya.id}/fees/receipts/${res.body.payments[0].id}`).expect(200);
    expect(receipt.body).toMatchObject({ studentName: 'Riya', amount: 7000, className: 'Class 8', sectionName: 'A' });
    expect((await parent.get(`/family/children/${kabir.id}/fees`)).status).toBe(404);
  });
});
