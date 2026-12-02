// Online fee payment through the family app against the console gateway: open an order,
// confirm it with the checkout signature, get a receipt; bad signatures and repeats are safe.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../src/common/institute.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let admin: ReturnType<TestApp['as']>;
let parent: ReturnType<TestApp['as']>;
let riya: Awaited<ReturnType<TestApp['admitStudent']>>;
let invoiceId: string;
let orderId: string;

const today = localDate('Asia/Kolkata');

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  admin = school.admin;
  riya = await t.admitStudent(admin, { name: 'Riya', sectionId: school.sectionA, rollNo: 1 });
  parent = t.as((await t.login(riya.guardianPhone)).accessToken, school.instituteId);
  const heads = (await admin.get('/fees/heads').expect(200)).body;
  const structure = (await admin.post('/fees/structures', { classId: school.classId, name: 'Class 8 fees', items: [{ headId: heads[0].id, label: 'Term 1', amount: 5000, dueDate: addDays(today, 10) }] }).expect(201)).body;
  await admin.post(`/fees/structures/${structure.id}/assign`, {}).expect(201);
  const fees = await parent.get(`/family/children/${riya.id}/fees`).expect(200);
  invoiceId = fees.body.invoices[0].id;
});
afterAll(() => t.close());

describe('online payment', () => {
  it('opens an order for the balance with what the checkout needs', async () => {
    const res = await parent.post(`/family/children/${riya.id}/fees/invoices/${invoiceId}/pay-online`, {}).expect(201);
    expect(res.body).toMatchObject({ provider: 'console', amount: 5000, currency: 'INR', studentName: 'Riya' });
    expect(res.body.providerOrderId).toMatch(/^order_console_/);
    orderId = res.body.orderId;
    const tooMuch = await parent.post(`/family/children/${riya.id}/fees/invoices/${invoiceId}/pay-online`, { amount: 5001 });
    expect(tooMuch.status).toBe(400);
  });

  it('rejects a bad signature and accepts the real one, issuing a receipt and a message', async () => {
    const bad = await parent.post(`/family/children/${riya.id}/fees/orders/${orderId}/confirm`, { providerPaymentId: 'pay_1', signature: 'forged' });
    expect(bad.status).toBe(403);
    const ok = await parent.post(`/family/children/${riya.id}/fees/orders/${orderId}/confirm`, { providerPaymentId: 'pay_1', signature: 'console' }).expect(201);
    expect(ok.body).toMatchObject({ amount: 5000, balance: 0 });
    expect(ok.body.receiptNo).toMatch(/^RCP-/);
    const fees = await parent.get(`/family/children/${riya.id}/fees`).expect(200);
    expect(fees.body).toMatchObject({ outstanding: 0 });
    expect(fees.body.payments[0]).toMatchObject({ method: 'online', amount: 5000 });
    await t.runNotifications();
    expect(t.whatsapp.to(riya.guardianPhone).at(-1)?.text).toContain('received Rs 5,000');
    // Confirming again returns the same receipt rather than paying twice.
    const again = await parent.post(`/family/children/${riya.id}/fees/orders/${orderId}/confirm`, { providerPaymentId: 'pay_1', signature: 'console' }).expect(201);
    expect(again.body.receiptNo).toBe(ok.body.receiptNo);
    const office = await admin.get('/fees/online-orders').expect(200);
    expect(office.body[0]).toMatchObject({ status: 'paid', provider: 'console', studentName: 'Riya' });
  });

  it('refuses a new order once nothing is due, and the webhook without a configured gateway', async () => {
    expect((await parent.post(`/family/children/${riya.id}/fees/invoices/${invoiceId}/pay-online`, {})).status).toBe(409);
    expect((await t.http.post('/payments/webhooks/razorpay').set('x-razorpay-signature', 'x').send({ event: 'payment.captured' })).status).toBe(403);
  });
});
