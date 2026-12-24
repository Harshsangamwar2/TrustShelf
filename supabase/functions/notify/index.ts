// TrustShelf `notify` edge function.
//   POST {"action":"test"}  + Authorization: Bearer <user JWT>   -> test notification to the caller's own devices
//   POST {"action":"config"}                                      -> { publicKey } (public; the browser needs it to subscribe)
//   POST {"action":"run"}   + x-cron-secret: <secret from Vault> -> generate alerts, then deliver pending pushes
// The cron secret is generated inside the database (Vault) and checked with the check_cron_secret RPC, so it never has to be
// copied anywhere. VAPID_* come from function secrets; SUPABASE_URL / SERVICE_ROLE are injected by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import {
  buildPayload,
  classifyPushError,
  planDeliveries,
  shouldDeleteAfterFailure,
} from './plan.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'https://trustshelf.vercel.app';

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// VAPID keys: use function secrets if someone set them, otherwise the pair kept in Vault (created on first use).
let vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
let vapidReady: Promise<boolean> | null = null;
function ensureVapid(): Promise<boolean> {
  vapidReady ??= (async () => {
    try {
      let pub = vapidPublic;
      let priv = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
      if (!pub || !priv) {
        const first = await admin.rpc('get_vapid_keys');
        let row = (first.data ?? [])[0];
        if (!row) {
          const k = webpush.generateVAPIDKeys();
          const made = await admin.rpc('init_vapid_keys', { p_public: k.publicKey, p_private: k.privateKey });
          row = (made.data ?? [])[0];
        }
        if (!row) return false;
        pub = row.public_key; priv = row.private_key;
      }
      webpush.setVapidDetails(VAPID_SUBJECT, pub, priv);
      vapidPublic = pub;
      return true;
    } catch (err) {
      console.error('vapid init failed', err);
      vapidReady = null; // try again on the next request
      return false;
    }
  })();
  return vapidReady;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

type Sub = { id: string; endpoint: string; p256dh: string; auth: string; fail_count: number };

/** Send one payload to every subscription; update subscription health; returns counts. */
async function deliver(subs: Sub[], payload: unknown) {
  let ok = 0, failed = 0, removed = 0;
  const body = JSON.stringify(payload);
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        body,
        { TTL: 6 * 3600, urgency: 'normal' },
      );
      ok++;
      await admin.from('push_subscriptions')
        .update({ last_success_at: new Date().toISOString(), fail_count: 0, last_error: null })
        .eq('id', s.id);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      const kind = classifyPushError(status);
      const failCount = s.fail_count + 1;
      if (shouldDeleteAfterFailure(kind, failCount)) {
        removed++;
        await admin.from('push_subscriptions').delete().eq('id', s.id);
      } else {
        failed++;
        await admin.from('push_subscriptions')
          .update({ fail_count: failCount, last_error: `${status ?? 'network'}: ${String((err as Error).message).slice(0, 200)}` })
          .eq('id', s.id);
      }
    }
  }
  return { ok, failed, removed };
}

async function handleTest(req: Request) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData, error: authErr } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (authErr || !user) return json({ error: 'Please sign in again.' }, 401);

  const { data: profile } = await admin.from('profiles').select('business_id').eq('id', user.id).maybeSingle();
  if (!profile) return json({ error: 'Finish setting up your business first.' }, 403);

  // light rate limit: one test every 10 seconds per user
  const since = new Date(Date.now() - 10_000).toISOString();
  const { count } = await admin.from('notifications').select('id', { count: 'exact', head: true })
    .eq('user_id', user.id).eq('kind', 'test').gte('created_at', since);
  if ((count ?? 0) > 0) return json({ error: 'Please wait a few seconds before sending another test.' }, 429);

  const { data: note, error: insErr } = await admin.from('notifications').insert({
    business_id: profile.business_id,
    user_id: user.id,
    kind: 'test',
    title: 'TrustShelf test notification',
    body: 'If you can read this, alerts can reach this device.',
    dedupe_key: `test:${crypto.randomUUID()}`,
  }).select('*').single();
  if (insErr || !note) return json({ error: 'Could not create the test notification.' }, 500);

  const { data: subs } = await admin.from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, fail_count').eq('user_id', user.id);
  const list = (subs ?? []) as Sub[];

  const pushConfigured = await ensureVapid();
  if (!pushConfigured) {
    return json({ inbox: true, subscriptions: list.length, pushed: 0, failed: 0, removed: 0, pushConfigured: false });
  }
  const r = await deliver(list, buildPayload(note));
  if (r.ok > 0) {
    await admin.from('notifications').update({ push_sent_at: new Date().toISOString() }).eq('id', note.id);
  }
  return json({ inbox: true, subscriptions: list.length, pushed: r.ok, failed: r.failed, removed: r.removed, pushConfigured: true });
}

async function handleRun(req: Request) {
  const provided = req.headers.get('x-cron-secret') ?? '';
  const { data: secretOk } = provided ? await admin.rpc('check_cron_secret', { p: provided }) : { data: false };
  if (secretOk !== true) return json({ error: 'Forbidden' }, 403);
  const { data: created, error: genErr } = await admin.rpc('generate_alerts');
  if (genErr) return json({ error: 'generate_alerts failed', detail: genErr.message }, 500);

  const pushConfigured = await ensureVapid();
  const summary = { generated: created ?? 0, claimed: 0, pushes: 0, delivered: 0, noSubscription: 0, failed: 0, removed: 0, pushConfigured };
  if (!pushConfigured) return json(summary);

  const { data: pending, error: claimErr } = await admin.rpc('claim_pending_notifications', { p_limit: 500 });
  if (claimErr) return json({ ...summary, error: 'claim failed', detail: claimErr.message }, 500);
  summary.claimed = pending?.length ?? 0;

  const plan = planDeliveries(pending ?? []);
  summary.pushes = plan.length;
  const userIds = [...new Set(plan.map((p) => p.userId))];
  const subsByUser = new Map<string, Sub[]>();
  if (userIds.length) {
    const { data: subs } = await admin.from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth, fail_count').in('user_id', userIds);
    for (const s of (subs ?? []) as (Sub & { user_id: string })[]) {
      if (!subsByUser.has(s.user_id)) subsByUser.set(s.user_id, []);
      subsByUser.get(s.user_id)!.push(s);
    }
  }

  for (const item of plan) {
    const subs = subsByUser.get(item.userId) ?? [];
    if (subs.length === 0) { summary.noSubscription++; continue; }
    const r = await deliver(subs, item.payload);
    summary.failed += r.failed;
    summary.removed += r.removed;
    if (r.ok > 0) {
      summary.delivered++;
      await admin.from('notifications').update({ push_sent_at: new Date().toISOString() }).in('id', item.notificationIds);
    }
  }
  return json(summary);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let action = '';
  try { action = (await req.json())?.action ?? ''; } catch { return json({ error: 'Invalid JSON' }, 400); }
  try {
    if (action === 'test') return await handleTest(req);
    if (action === 'run') return await handleRun(req);
    if (action === 'config') return (await ensureVapid()) ? json({ publicKey: vapidPublic }) : json({ error: 'Push is not available right now.' }, 503);
    return json({ error: 'Unknown action' }, 400);
  } catch (err) {
    console.error('notify error', err);
    return json({ error: 'Unexpected error' }, 500);
  }
});
