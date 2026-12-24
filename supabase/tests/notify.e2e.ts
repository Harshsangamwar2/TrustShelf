// Runs the REAL functions/notify/index.ts under Deno with: mocked Supabase REST/auth (global fetch override)
// and a local HTTPS "push service" the real web-push library talks to. Run via run-notify-e2e.mjs.
import webpush from 'npm:web-push@3.6.7';

const SB = 'http://sb.mock';
const vapid = webpush.generateVAPIDKeys();
const sub = webpush.generateVAPIDKeys(); // any P-256 keypair works as a subscriber's p256dh
const auth = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
Deno.env.set('SUPABASE_URL', SB);
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
Deno.env.set('VAPID_PUBLIC_KEY', vapid.publicKey);
Deno.env.set('VAPID_PRIVATE_KEY', vapid.privateKey);
Deno.env.set('VAPID_SUBJECT', 'mailto:test@example.com');

// ── local HTTPS push service ──
const pushLog: { path: string; headers: Record<string, string>; bytes: number }[] = [];
const server = Deno.serve({ port: 0, hostname: '127.0.0.1', cert: Deno.readTextFileSync(Deno.env.get('TEST_CERT')!), key: Deno.readTextFileSync(Deno.env.get('TEST_KEY')!), onListen() {} },
  async (req) => {
    const p = new URL(req.url).pathname;
    const body = new Uint8Array(await req.arrayBuffer());
    pushLog.push({ path: p, headers: Object.fromEntries(req.headers), bytes: body.length });
    if (p.startsWith('/gone')) return new Response('gone', { status: 410 });
    if (p.startsWith('/boom')) return new Response('boom', { status: 500 });
    return new Response(null, { status: 201 });
  });
const PUSH = `https://localhost:${(server.addr as Deno.NetAddr).port}`;

// ── mock Supabase ──
type Row = Record<string, any>;
const db: Record<string, Row[]> = { profiles: [], notifications: [], push_subscriptions: [] };
let idc = 0;
const rpcHandlers: Record<string, (args: any) => any> = { check_cron_secret: ({ p }) => p === 'cron-secret-123' };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input: any, init?: any) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.origin !== SB) return realFetch(req);
  const json = (b: unknown, s = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json', ...h } });
  if (url.pathname === '/auth/v1/user') {
    const t = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (t === 'good-token') return json({ id: 'u1', aud: 'authenticated', email: 'a@t.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' });
    if (t === 'nobiz-token') return json({ id: 'u9', aud: 'authenticated', email: 'n@t.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' });
    return json({ message: 'bad jwt' }, 401);
  }
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const name = url.pathname.split('/').pop()!;
    const args = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    return json(rpcHandlers[name](args));
  }
  const table = url.pathname.split('/')[3];
  const rows = db[table];
  const match = (r: Row) => [...url.searchParams].every(([k, v]) => {
    if (['select', 'order', 'limit', 'columns'].includes(k)) return true;
    if (v.startsWith('eq.')) return String(r[k]) === v.slice(3);
    if (v.startsWith('gte.')) return String(r[k]) >= v.slice(4);
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(r[k]));
    return true;
  });
  const wantObject = (req.headers.get('accept') ?? '').includes('vnd.pgrst.object+json');
  const out = (list: Row[], status = 200) => wantObject ? (list.length === 1 ? json(list[0], status) : json({ code: 'PGRST116', message: 'no rows' }, 406)) : json(list, status);
  if (req.method === 'GET' || req.method === 'HEAD') {
    const list = rows.filter(match);
    if (req.method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${list.length}` } });
    return out(list);
  }
  if (req.method === 'POST') {
    const b = await req.json(); const arr = (Array.isArray(b) ? b : [b]).map((x) => ({ id: `id${++idc}`, created_at: new Date().toISOString(), push_sent_at: null, ...x }));
    rows.push(...arr); return out(arr, 201);
  }
  if (req.method === 'PATCH') { const b = await req.json(); const list = rows.filter(match); list.forEach((r) => Object.assign(r, b)); return out(list); }
  if (req.method === 'DELETE') { const list = rows.filter(match); db[table] = rows.filter((r) => !list.includes(r)); return out(list); }
  return json({}, 405);
};

// ── load the function and capture its handler ──
let handler!: (r: Request) => Promise<Response>;
(Deno as any).serve = (h: any) => { handler = h; return {}; };
await import('../functions/notify/index.ts');

const call = (body: unknown, headers: Record<string, string> = {}, method = 'POST') =>
  handler(new Request('http://fn/notify', { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'POST' ? JSON.stringify(body) : undefined }));
let failures = 0;
const check = (name: string, cond: boolean, extra?: unknown) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : ' ' + JSON.stringify(extra)}`); if (!cond) failures++; };
const subRow = (user: string, path: string) => ({ id: `s-${user}-${path}`, user_id: user, business_id: 'b1', endpoint: `${PUSH}/${path}`, p256dh: sub.publicKey, auth, fail_count: 0 });

// CORS + method + secret gate
let r = await call({}, {}, 'OPTIONS'); check('OPTIONS -> 200 + CORS', r.status === 200 && r.headers.get('access-control-allow-origin') === '*');
r = await call({ action: 'run' }); check('run without secret -> 403', r.status === 403);
r = await call({ action: 'run' }, { 'x-cron-secret': 'nope' }); check('run with wrong secret -> 403', r.status === 403);
r = await call({ action: 'wat' }); check('unknown action -> 400', r.status === 400);

// test action
db.profiles.push({ id: 'u1', business_id: 'b1' });
r = await call({ action: 'test' }, { authorization: 'Bearer bad' }); check('test with bad token -> 401', r.status === 401);
r = await call({ action: 'test' }, { authorization: 'Bearer nobiz-token' }); check('test without a business -> 403', r.status === 403);
db.push_subscriptions.push(subRow('u1', 'ok/1'), subRow('u1', 'gone/1'), subRow('u1', 'boom/1'), subRow('u2', 'ok/other-user'));
r = await call({ action: 'test' }, { authorization: 'Bearer good-token' });
let j = await r.json();
check('test: 200 inbox row + 1 pushed, 1 removed (410), 1 failed (500)', r.status === 200 && j.inbox && j.pushed === 1 && j.removed === 1 && j.failed === 1 && j.subscriptions === 3, j);
check('test: 410 subscription deleted, 500 subscription kept with fail_count', !db.push_subscriptions.some((s) => s.id.includes('gone')) && db.push_subscriptions.find((s) => s.id.includes('boom'))!.fail_count === 1);
check('test: other user\'s device was NOT contacted', !pushLog.some((l) => l.path.includes('other-user')));
const t = db.notifications.find((n) => n.kind === 'test')!;
check('test: inbox row created for caller and marked sent', t && t.user_id === 'u1' && t.business_id === 'b1' && !!t.push_sent_at, t);
const okReq = pushLog.find((l) => l.path === '/ok/1')!;
check('test: real web-push request is VAPID-signed + aes128gcm encrypted', !!okReq && /^vapid t=.+, k=.+/.test(okReq.headers['authorization']) && okReq.headers['content-encoding'] === 'aes128gcm' && okReq.bytes > 100, okReq);
r = await call({ action: 'test' }, { authorization: 'Bearer good-token' }); check('test: immediate repeat -> 429', r.status === 429);

// run action
const N = (user: string, i: number, extra: Row = {}) => ({ id: `n-${user}-${i}`, user_id: user, business_id: 'b1', kind: 'expiry_soon', product_id: `p${i}`, title: `T${i}`, body: 'b', created_at: `2026-01-01T00:00:0${i}Z`, push_sent_at: null, push_attempts: 0, ...extra });
db.push_subscriptions = [subRow('u1', 'ok/u1'), subRow('u2', 'ok/u2')];
db.notifications = [N('u1', 1), N('u1', 2), ...[1, 2, 3, 4, 5].map((i) => N('u2', i)), N('u3', 1)];
rpcHandlers.generate_alerts = () => 8;
rpcHandlers.claim_pending_notifications = () => db.notifications.filter((n) => !n.push_sent_at).map((n) => ({ ...n, push_attempts: n.push_attempts + 1 }));
pushLog.length = 0;
r = await call({ action: 'run' }, { 'x-cron-secret': 'cron-secret-123' }); j = await r.json();
check('run: summary counts', r.status === 200 && j.generated === 8 && j.claimed === 8 && j.pushes === 4 && j.delivered === 3 && j.noSubscription === 1, j);
check('run: u1 got 2 individual pushes, u2 got ONE summary, u3 (no device) none', pushLog.filter((l) => l.path === '/ok/u1').length === 2 && pushLog.filter((l) => l.path === '/ok/u2').length === 1 && pushLog.length === 3, pushLog.map((l) => l.path));
check('run: delivered notifications marked sent; u3 untouched', db.notifications.filter((n) => n.user_id === 'u2').every((n) => n.push_sent_at) && db.notifications.filter((n) => n.user_id === 'u1').every((n) => n.push_sent_at) && !db.notifications.find((n) => n.user_id === 'u3')!.push_sent_at);
pushLog.length = 0;
r = await call({ action: 'run' }, { 'x-cron-secret': 'cron-secret-123' }); j = await r.json();
check('run again: no duplicate pushes to already-sent notifications', pushLog.length === 0 && j.delivered === 0, { j, pushLog: pushLog.length });

server.shutdown();
console.log(failures === 0 ? 'ALL OK' : `${failures} FAILED`);
Deno.exit(failures === 0 ? 0 : 1);
