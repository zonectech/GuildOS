// Phone and computer notifications that arrive even when Kintriva is closed (Web Push).
// The service worker (/sw.js) shows them; the API keeps one subscription per device.
import { api } from '@/lib/api/client';

export type PushState = 'unsupported' | 'off-server' | 'blocked' | 'off' | 'on';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  // The worker is registered in production builds only (components/shell/pwa.tsx).
  return (await navigator.serviceWorker.getRegistration('/')) ?? null;
}

/** Where this device stands: can it get notifications, and is it signed up? */
export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const { enabled } = await api<{ enabled: boolean; publicKey: string }>('/api/notifications/push/public-key');
  if (!enabled) return 'off-server';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await registration();
  if (!reg) return 'unsupported';
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Asks for permission (the browser's own prompt) and signs this device up. */
export async function turnPushOn(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const { enabled, publicKey } = await api<{ enabled: boolean; publicKey: string }>('/api/notifications/push/public-key');
  if (!enabled || !publicKey) return 'off-server';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  if (!reg) return 'unsupported';
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await api('/api/notifications/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON() }) });
  return 'on';
}

/** Stops notifications on this device. */
export async function turnPushOff(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const sub = await (await registration())?.pushManager.getSubscription();
  if (sub) {
    await api('/api/notifications/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  }
  return 'off';
}

/** Log-out: the next person on this phone must not get your notifications. The API drops the
 *  subscription itself the next time it tries to send (the push service answers "gone"). */
export function forgetPushOnDevice() {
  if (!supported()) return;
  void registration().then((r) => r?.pushManager.getSubscription()).then((s) => s?.unsubscribe()).catch(() => undefined);
}
