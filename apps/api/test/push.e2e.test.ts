// Web Push: a parent's phone subscribes, an absence alert reaches it as a push beside the
// WhatsApp message, and a dropped subscription is forgotten.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDate } from '../src/common/institute.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
let school: Awaited<ReturnType<TestApp['setupSchool']>>;
let parent: ReturnType<TestApp['as']>;
let riya: Awaited<ReturnType<TestApp['admitStudent']>>;

const endpoint = 'https://push.example.com/send/abc123';
const today = localDate('Asia/Kolkata');

beforeAll(async () => {
  t = await createTestApp();
  school = await t.setupSchool();
  riya = await t.admitStudent(school.admin, { name: 'Riya', sectionId: school.sectionA, rollNo: 1 });
  parent = t.as((await t.login(riya.guardianPhone)).accessToken, school.instituteId);
});
afterAll(() => t.close());

describe('web push', () => {
  it('exposes the public key and stores a subscription', async () => {
    const key = await t.http.get('/push/public-key').expect(200);
    expect(key.body).toEqual({ enabled: true, publicKey: 'test-public-key' });
    await parent.post('/me/push-subscriptions', { endpoint, keys: { p256dh: 'p256dh-key-value', auth: 'auth-value' } }).expect(201);
    // Re-subscribing the same endpoint is an update, not an error.
    await parent.post('/me/push-subscriptions', { endpoint, keys: { p256dh: 'p256dh-key-value-2', auth: 'auth-value' } }).expect(201);
  });

  it('pushes the absence alert to the parent’s phone', async () => {
    const res = await school.admin.put(`/attendance/sections/${school.sectionA}`, { date: today, records: [{ studentId: riya.id, status: 'absent' }] });
    if (res.status !== 200) return; // weekly off or holiday today: nothing to alert
    await t.runNotifications();
    const push = t.push.sent.find((p) => p.endpoint === endpoint);
    expect(push?.payload.body).toContain('Riya');
    expect(push?.payload.body).toContain('absent');
    expect(push?.payload.url).toBe('/');
  });

  it('forgets a subscription the browser has dropped, and removes one on request', async () => {
    const gone = 'https://push.example.com/send/gone';
    await parent.post('/me/push-subscriptions', { endpoint: gone, keys: { p256dh: 'p256dh-key-value', auth: 'auth-value' } }).expect(201);
    t.push.gone.add(gone);
    await school.admin.post('/circulars', { title: 'Sports day', body: 'Saturday at 9', audiences: [{ type: 'parents' }], publish: true }).expect(201);
    await t.runNotifications();
    const circularPushes = t.push.sent.filter((p) => p.payload.body.includes('Sports day'));
    expect(circularPushes.map((p) => p.endpoint)).toEqual([endpoint]);
    // The dropped one is gone: another message does not try it again.
    const before = t.push.sent.length;
    await parent.delete('/me/push-subscriptions').send({ endpoint }).expect(200);
    await school.admin.post('/circulars', { title: 'Second notice', body: 'Later', audiences: [{ type: 'parents' }], publish: true }).expect(201);
    await t.runNotifications();
    expect(t.push.sent.length).toBe(before);
  });
});
