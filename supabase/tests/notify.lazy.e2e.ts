// Keys-in-Vault path: no VAPID env, the function must create a key pair once, store it, reuse it, and serve the public key.
import webpush from 'npm:web-push@3.6.7';
const SB = 'http://sb.mock';
Deno.env.set('SUPABASE_URL', SB);
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
let stored: { public_key: string; private_key: string } | null = null;
const calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input: any, init?: any) => {
  const req = new Request(input, init); const url = new URL(req.url);
  if (url.origin !== SB) return realFetch(req);
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const name = url.pathname.split('/').pop()!; calls.push(name);
  const args = await req.json().catch(() => ({}));
  if (name === 'get_vapid_keys') return json(stored ? [stored] : []);
  if (name === 'init_vapid_keys') { stored ??= { public_key: args.p_public, private_key: args.p_private }; return json([stored]); }
  if (name === 'check_cron_secret') return json(false);
  return json({});
};
let handler!: (r: Request) => Promise<Response>;
(Deno as any).serve = (h: any) => { handler = h; return {}; };
await import('../functions/notify/index.ts');
const call = (body: unknown) => handler(new Request('http://fn/notify', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
let bad = 0; const check = (n: string, ok: boolean) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}`); if (!ok) bad++; };

let r = await call({ action: 'config' }); let j = await r.json();
check('config creates keys on first use and returns a valid public key', r.status === 200 && typeof j.publicKey === 'string' && j.publicKey.length > 60);
check('keys were stored once', stored?.public_key === j.publicKey && calls.filter((c) => c === 'init_vapid_keys').length === 1);
r = await call({ action: 'config' }); const j2 = await r.json();
check('second config call returns the same key without creating another', j2.publicKey === j.publicKey && calls.filter((c) => c === 'init_vapid_keys').length === 1);
check('stored private key can sign (valid VAPID pair)', (() => { try { webpush.setVapidDetails('https://x.example', stored!.public_key, stored!.private_key); return true; } catch { return false; } })());
r = await call({ action: 'run' }); check('run without a valid cron secret -> 403', r.status === 403);
console.log(bad ? `\n${bad} FAILED` : '\nALL OK'); Deno.exit(bad ? 1 : 0);
