import { api } from './api';

const DISMISSED = 'erp.push.dismissed';

export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function toKey(base64: string) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Registers the worker, asks for permission and stores the subscription on the server. */
export async function enablePush(publicKey: string) {
  const registration = await navigator.serviceWorker.register('/sw.js');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications were not allowed');
  const existing = await registration.pushManager.getSubscription();
  const sub = existing ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) as BufferSource }));
  const json = sub.toJSON();
  await api('/me/push-subscriptions', { method: 'POST', body: { endpoint: json.endpoint, keys: json.keys, userAgent: navigator.userAgent.slice(0, 200) } });
}

export async function disablePush() {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return;
  await api('/me/push-subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => undefined);
  await sub.unsubscribe();
}

export function pushDismissed() {
  try {
    return localStorage.getItem(DISMISSED) === '1';
  } catch {
    return false;
  }
}

export function dismissPush() {
  try {
    localStorage.setItem(DISMISSED, '1');
  } catch {
    // storage blocked
  }
}
