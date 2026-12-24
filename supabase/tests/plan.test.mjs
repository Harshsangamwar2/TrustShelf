import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const plan = await import(pathToFileURL(path.resolve('..', 'functions', 'notify', 'plan.js')).href);

const mk = (user, i, extra = {}) => ({ id: `n${user}${i}`, user_id: user, title: `T${i}`, body: `B${i}`, product_id: `p${i}`, created_at: `2026-01-01T00:00:0${i}Z`, ...extra });

test('<=3 pending per user -> one push each', () => {
  const out = plan.planDeliveries([mk('u1', 1), mk('u1', 2), mk('u1', 3)]);
  assert.equal(out.length, 3);
  assert.ok(out.every((p) => p.notificationIds.length === 1));
  assert.equal(out[0].payload.url, '/product/p1');
});

test('>3 pending per user -> single summary covering all ids', () => {
  const list = [1, 2, 3, 4, 5].map((i) => mk('u1', i));
  const out = plan.planDeliveries(list);
  assert.equal(out.length, 1);
  assert.equal(out[0].notificationIds.length, 5);
  assert.equal(out[0].payload.url, '/alerts');
  assert.match(out[0].payload.title, /5 items/);
  assert.match(out[0].payload.body, /and 2 more/);
});

test('users are planned independently and each id appears exactly once', () => {
  const list = [...[1, 2, 3, 4].map((i) => mk('u1', i)), mk('u2', 1), mk('u2', 2)];
  const out = plan.planDeliveries(list);
  assert.equal(out.filter((p) => p.userId === 'u1').length, 1);
  assert.equal(out.filter((p) => p.userId === 'u2').length, 2);
  const ids = out.flatMap((p) => p.notificationIds);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, list.length);
});

test('payload for a notification without product points to /alerts', () => {
  assert.equal(plan.buildPayload({ id: 'x', title: 't', body: '', product_id: null }).url, '/alerts');
});

test('classifyPushError', () => {
  assert.equal(plan.classifyPushError(404), 'remove');
  assert.equal(plan.classifyPushError(410), 'remove');
  assert.equal(plan.classifyPushError(429), 'retry');
  assert.equal(plan.classifyPushError(503), 'retry');
  assert.equal(plan.classifyPushError(undefined), 'retry');
  assert.equal(plan.classifyPushError(401), 'fail');
  assert.equal(plan.classifyPushError(400), 'fail');
});

test('shouldDeleteAfterFailure', () => {
  assert.equal(plan.shouldDeleteAfterFailure('remove', 1), true);
  assert.equal(plan.shouldDeleteAfterFailure('retry', 4), false);
  assert.equal(plan.shouldDeleteAfterFailure('retry', 5), true);
});

test('safeEqual', async () => {
  assert.equal(await plan.safeEqual('secret', 'secret'), true);
  assert.equal(await plan.safeEqual('secret', 'secreT'), false);
  assert.equal(await plan.safeEqual('secret', ''), false);
  assert.equal(await plan.safeEqual(null, 'x'), false);
});
