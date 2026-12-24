// Browser-side Web Push: capability detection, permission, subscribe/unsubscribe.
let VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';
// The server creates and keeps the signing keys; the browser only needs the public half, fetched once at start-up.
export async function loadPushConfig() {
  const base = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (VAPID || !base || !key) return VAPID;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(`${base}/functions/v1/notify`, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ action: 'config' }) });
    clearTimeout(t);
    if (res.ok) VAPID = (await res.json()).publicKey || '';
  } catch { /* push stays "not configured"; the rest of the app is unaffected */ }
  return VAPID;
}

const b64ToU8 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
const abToB64Url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function isStandalone() { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; }
export function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }

// → 'ready' | 'denied' | 'unsupported' | 'needs-install' (iOS outside the installed app) | 'not-configured'
export function pushState() {
  if (!VAPID) return 'not-configured';
  if (isIOS() && !isStandalone()) return 'needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}
export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  try { return await navigator.serviceWorker.register('/sw.js'); } catch { return null; }
}
export async function currentSubscription() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
// Must be called from a user gesture (button click).
export async function enablePush(api) {
  const state = pushState();
  if (state !== 'ready') throw Object.assign(new Error(state), { state });
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw Object.assign(new Error('denied'), { state: 'denied' });
  const reg = (await navigator.serviceWorker.getRegistration()) || (await registerSW());
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID) });
  const j = sub.toJSON();
  await api.push.saveSubscription({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh || abToB64Url(sub.getKey('p256dh')), auth: j.keys?.auth || abToB64Url(sub.getKey('auth')), userAgent: navigator.userAgent.slice(0, 200) });
  return sub;
}
export async function disablePush(api) {
  const sub = await currentSubscription();
  if (sub) { await api.push.deleteSubscription(sub.endpoint).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
}
