// Pure planning logic for the notify function (no imports so Node can unit-test it).

export const MAX_INDIVIDUAL_PUSHES = 3;

/** Payload delivered to the service worker. `url` is an in-app path. */
export function buildPayload(n) {
  return {
    title: n.title,
    body: n.body || '',
    tag: `ts-${n.id}`,
    url: n.product_id ? `/product/${n.product_id}` : '/alerts',
    notificationId: n.id,
  };
}

export function buildSummaryPayload(list) {
  const count = list.length;
  const top = list.slice(0, 3).map((n) => n.title).join(' · ');
  return {
    title: `${count} items need attention`,
    body: count > 3 ? `${top} · and ${count - 3} more` : top,
    tag: 'ts-summary',
    url: '/alerts',
    notificationId: null,
  };
}

/**
 * Group pending notifications by recipient. <= max per user -> one push each,
 * otherwise a single summary push. Every notification id is covered exactly once.
 * @returns {{userId:string, notificationIds:string[], payload:object}[]}
 */
export function planDeliveries(pending, max = MAX_INDIVIDUAL_PUSHES) {
  const byUser = new Map();
  for (const n of pending) {
    if (!byUser.has(n.user_id)) byUser.set(n.user_id, []);
    byUser.get(n.user_id).push(n);
  }
  const plan = [];
  for (const [userId, list] of byUser) {
    list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    if (list.length <= max) {
      for (const n of list) plan.push({ userId, notificationIds: [n.id], payload: buildPayload(n) });
    } else {
      plan.push({ userId, notificationIds: list.map((n) => n.id), payload: buildSummaryPayload(list) });
    }
  }
  return plan;
}

/**
 * Classify a web-push failure.
 *  remove -> subscription is gone (404/410): delete it
 *  retry  -> transient (429, 5xx, network): count a failure, try again later
 *  fail   -> permanent for this request (400/401/403/413...): count a failure
 */
export function classifyPushError(statusCode) {
  if (statusCode === 404 || statusCode === 410) return 'remove';
  if (statusCode === undefined || statusCode === null || statusCode === 429 || statusCode >= 500) return 'retry';
  return 'fail';
}

export const MAX_SUBSCRIPTION_FAILURES = 5;

/** Whether a subscription that just failed should be deleted. */
export function shouldDeleteAfterFailure(kind, failCountAfter) {
  return kind === 'remove' || failCountAfter >= MAX_SUBSCRIPTION_FAILURES;
}

/** Constant-time string compare (hash both sides first so length doesn't leak). */
export async function safeEqual(a, b, digest = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))) {
  const [x, y] = await Promise.all([digest(String(a ?? '')), digest(String(b ?? ''))]);
  const xa = new Uint8Array(x), ya = new Uint8Array(y);
  let diff = xa.length ^ ya.length;
  for (let i = 0; i < xa.length && i < ya.length; i++) diff |= xa[i] ^ ya[i];
  return diff === 0;
}
