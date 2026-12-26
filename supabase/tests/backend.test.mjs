import test, { describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, newUser, as, svc, admin, seedWorld, addProduct, today } from './helpers.mjs';

const rejects = (p, re) => assert.rejects(p, re);

// ───────────────────────────── onboarding ─────────────────────────────
describe('onboarding RPCs', () => {
  let db, u;
  before(async () => { db = await makeDb(); u = {}; for (const n of ['o', 'e', 'x', 'anon']) u[n] = await newUser(db, `${n}@t.test`); });

  test('unauthenticated callers are rejected', async () => {
    await rejects(as(db, null, `select public.create_business('Shop', 'Me')`), /sign in|permission denied/i);
  });
  test('validation: short business name, unknown timezone', async () => {
    await rejects(as(db, u.o, `select public.create_business('A', 'Me')`), /Business name/);
    await rejects(as(db, u.o, `select public.create_business('Good Shop', 'Me', 'Mars/Olympus')`), /time zone/i);
  });
  test('create_business makes an owner, prefs row, audit row', async () => {
    const r = await as(db, u.o, `select public.create_business('  Good Shop ', ' Asha ') id`);
    assert.ok(r.rows[0].id);
    const p = (await admin(db, `select role, display_name from profiles where id = $1`, [u.o])).rows[0];
    assert.deepEqual(p, { role: 'owner', display_name: 'Asha' });
    assert.equal((await admin(db, `select count(*)::int c from notification_prefs where user_id = $1`, [u.o])).rows[0].c, 1);
    assert.equal((await admin(db, `select count(*)::int c from audit_log where action='business_created'`)).rows[0].c, 1);
  });
  test('cannot create a second business or join another while a member', async () => {
    await rejects(as(db, u.o, `select public.create_business('Another', 'Me')`), /already belong/);
    const code = (await as(db, u.o, `select public.get_join_code() c`)).rows[0].c;
    await rejects(as(db, u.o, `select public.join_business($1, 'Me')`, [code]), /already belong/);
  });
  test('join: code is trimmed + case-insensitive; becomes employee', async () => {
    const code = (await as(db, u.o, `select public.get_join_code() c`)).rows[0].c;
    assert.match(code, /^[0-9A-F]{10}$/);
    await as(db, u.e, `select public.join_business($1, 'Ravi')`, [`  ${code.toLowerCase()} `]);
    assert.equal((await admin(db, `select role from profiles where id=$1`, [u.e])).rows[0].role, 'employee');
    await rejects(as(db, u.e, `select public.join_business($1, 'Ravi')`, [code]), /already belong/);
  });
  test('bad join code gives a generic error and creates nothing', async () => {
    await rejects(as(db, u.x, `select public.join_business('NOPE123456', 'X')`), /not valid/);
    assert.equal((await admin(db, `select count(*)::int c from profiles where id=$1`, [u.x])).rows[0].c, 0);
  });
  test('join code is owner-only (RPC) and the secrets table is unreadable', async () => {
    await rejects(as(db, u.e, `select public.get_join_code()`), /Only the owner/);
    await rejects(as(db, u.e, `select * from public.business_secrets`), /permission denied/i);
    await rejects(as(db, u.o, `select * from public.business_secrets`), /permission denied/i);
    await rejects(as(db, null, `select * from public.products`, [], 'anon'), /permission denied/i);
  });
  test('employee cannot rotate the code; owner can and old code stops working', async () => {
    await rejects(as(db, u.e, `select public.rotate_join_code()`), /Only the owner/);
    const old = (await as(db, u.o, `select public.get_join_code() c`)).rows[0].c;
    const neu = (await as(db, u.o, `select public.rotate_join_code() c`)).rows[0].c;
    assert.notEqual(old, neu);
    await rejects(as(db, u.x, `select public.join_business($1, 'X')`, [old]), /not valid/);
    await as(db, u.x, `select public.join_business($1, 'X')`, [neu]);
  });
});

// ───────────────────────────── RLS isolation + role permissions ─────────────────────────────
describe('tenant isolation & roles', () => {
  let db, w, prodA, prodB;
  before(async () => {
    db = await makeDb(); w = await seedWorld(db);
    prodA = await addProduct(db, w.ownerA, { name: 'A-Milk', days: 1, qty: 3, barcode: '111' });
    prodB = await addProduct(db, w.ownerB, { name: 'B-Atta', days: 1, qty: 3, barcode: '111' }); // same barcode, different tenant: allowed
    await as(db, w.empA, `insert into public.scans (code, found, method, product_id) values ($1, true, 'camera', $2)`, [prodA.code, prodA.id]);
    await as(db, w.ownerA, `insert into public.scans (code, found, method) values ('FS-00000000', false, 'manual')`);
    await as(db, w.empA, `select public.save_push_subscription('https://push.example/a1', 'k', 'a', 'UA')`);
    await svc(db, `select public.generate_alerts()`);
  });

  test('same barcode in two businesses is fine; code is generated per tenant', () => {
    assert.match(prodA.code, /^FS-[0-9A-F]{8}$/);
    assert.equal(prodA.business_id, w.bizA);
    assert.equal(prodB.business_id, w.bizB);
  });

  for (const who of ['ownerB', 'empB']) {
    test(`${who} sees none of business A's data`, async () => {
      const q = async (sql) => (await as(db, w[who], sql, [w.bizA])).rows[0].c;
      assert.equal(await q(`select count(*)::int c from public.products where business_id = $1`), 0);
      assert.equal(await q(`select count(*)::int c from public.profiles where business_id = $1`), 0);
      assert.equal(await q(`select count(*)::int c from public.scans where business_id = $1`), 0);
      assert.equal(await q(`select count(*)::int c from public.notifications where business_id = $1`), 0);
      assert.equal(await q(`select count(*)::int c from public.push_subscriptions where business_id = $1`), 0);
      assert.equal(await q(`select count(*)::int c from public.audit_log where business_id = $1`), 0);
      assert.equal(await q(`select count(*)::int c from public.businesses where id = $1`), 0);
      // and sees only its own rows in total
      const all = (await as(db, w[who], `select (select count(*) from public.products)::int p, (select count(*) from public.profiles)::int pr`)).rows[0];
      assert.equal(all.p, 1); assert.equal(all.pr, 2);
    });
  }

  test('owner of B cannot modify/delete/adjust A rows or remove A members', async () => {
    assert.equal((await as(db, w.ownerB, `update public.products set name='hacked' where id=$1 returning id`, [prodA.id])).rows.length, 0);
    assert.equal((await as(db, w.ownerB, `delete from public.products where id=$1 returning id`, [prodA.id])).rows.length, 0);
    await rejects(as(db, w.ownerB, `select public.adjust_stock($1, 5)`, [prodA.id]), /Product not found/);
    await rejects(as(db, w.ownerB, `select public.remove_member($1)`, [w.empA]), /not found/);
    assert.equal((await admin(db, `select name from products where id=$1`, [prodA.id])).rows[0].name, 'A-Milk');
  });

  test('client-supplied business_id is overridden by the server', async () => {
    const r = await as(db, w.ownerB, `insert into public.products (business_id, name, expiry_date) values ($1, 'Sneaky', current_date + 5) returning business_id`, [w.bizA]);
    assert.equal(r.rows[0].business_id, w.bizB);
  });

  test('scan user_id is forced to the caller; cross-tenant product_id is refused', async () => {
    const r = await as(db, w.empB, `insert into public.scans (user_id, code, found, method) values ($1, 'x', false, 'manual') returning user_id, business_id`, [w.ownerB]);
    assert.equal(r.rows[0].user_id, w.empB); assert.equal(r.rows[0].business_id, w.bizB);
    await rejects(as(db, w.empB, `insert into public.scans (code, found, method, product_id) values ('x', true, 'camera', $1)`, [prodA.id]), /row-level security/);
  });

  test('B cannot read or delete A push subscriptions or mark A notifications read', async () => {
    assert.equal((await as(db, w.ownerB, `delete from public.push_subscriptions where endpoint='https://push.example/a1' returning id`)).rows.length, 0);
    const nA = (await admin(db, `select id from notifications where business_id=$1 limit 1`, [w.bizA])).rows[0].id;
    assert.equal((await as(db, w.ownerB, `select public.mark_notifications_read(array[$1::uuid]) n`, [nA])).rows[0].n, 0);
    assert.equal((await admin(db, `select read_at from notifications where id=$1`, [nA])).rows[0].read_at, null);
  });

  describe('employee limits', () => {
    test('cannot insert, update or delete products directly', async () => {
      await rejects(as(db, w.empA, `insert into public.products (name, expiry_date) values ('x', current_date + 3)`), /row-level security/);
      assert.equal((await as(db, w.empA, `update public.products set quantity = 999 where id=$1 returning id`, [prodA.id])).rows.length, 0);
      assert.equal((await as(db, w.empA, `update public.products set recall_status='recall' where id=$1 returning id`, [prodA.id])).rows.length, 0);
      assert.equal((await as(db, w.empA, `delete from public.products where id=$1 returning id`, [prodA.id])).rows.length, 0);
      assert.equal((await admin(db, `select quantity, recall_status from products where id=$1`, [prodA.id])).rows[0].recall_status, 'none');
    });
    test('cannot rotate code, remove members, import, read audit log, or see the join code', async () => {
      await rejects(as(db, w.empA, `select public.rotate_join_code()`), /Only the owner/);
      await rejects(as(db, w.empA, `select public.remove_member($1)`, [w.empA2]), /Only the owner/);
      await rejects(as(db, w.empA, `select public.import_local_products('[]'::jsonb)`), /Only the owner/);
      await rejects(as(db, w.empA, `select public.get_join_code()`), /Only the owner/);
      assert.equal((await as(db, w.empA, `select count(*)::int c from public.audit_log`)).rows[0].c, 0);
    });
    test('CAN read products, adjust stock (audited), record scans, and sees only own scans', async () => {
      assert.equal((await as(db, w.empA, `select count(*)::int c from public.products`)).rows[0].c, 1);
      assert.equal((await as(db, w.empA, `select public.adjust_stock($1, 4) q`, [prodA.id])).rows[0].q, 7);
      assert.equal((await as(db, w.empA, `select public.adjust_stock($1, -100) q`, [prodA.id])).rows[0].q, 0, 'floors at zero');
      await as(db, w.empA, `select public.adjust_stock($1, 10)`, [prodA.id]);
      await rejects(as(db, w.empA, `select public.adjust_stock($1, 0)`, [prodA.id]), /between 1 and 100000/);
      await rejects(as(db, w.empA, `select public.adjust_stock($1, 100001)`, [prodA.id]), /between 1 and 100000/);
      assert.equal((await admin(db, `select count(*)::int c from audit_log where action='stock_adjusted'`)).rows[0].c >= 3, true);
      const mine = (await as(db, w.empA, `select count(*)::int c from public.scans`)).rows[0].c;
      const owner = (await as(db, w.ownerA, `select count(*)::int c from public.scans`)).rows[0].c;
      assert.equal(mine, 1); assert.equal(owner, 2);
      const other = (await as(db, w.empA2, `select count(*)::int c from public.scans`)).rows[0].c;
      assert.equal(other, 0);
    });
    test('members can list teammates; employee cannot edit profiles', async () => {
      assert.equal((await as(db, w.empA, `select count(*)::int c from public.profiles`)).rows[0].c, 3);
      await rejects(as(db, w.empA, `update public.profiles set role='owner' where id=$1`, [w.empA]), /permission denied/i);
      await rejects(as(db, w.ownerA, `update public.profiles set role='employee' where id=$1`, [w.ownerA]), /permission denied/i);
    });
  });

  test('owner can remove an employee: access, subscriptions and inbox are cleaned up', async () => {
    await as(db, w.empA2, `select public.save_push_subscription('https://push.example/a2', 'k', 'a', 'UA')`);
    await as(db, w.ownerA, `select public.remove_member($1)`, [w.empA2]);
    assert.equal((await as(db, w.empA2, `select count(*)::int c from public.products`)).rows[0].c, 0);
    assert.equal((await admin(db, `select count(*)::int c from push_subscriptions where user_id=$1`, [w.empA2])).rows[0].c, 0);
    assert.equal((await admin(db, `select count(*)::int c from notifications where user_id=$1`, [w.empA2])).rows[0].c, 0);
    await rejects(as(db, w.ownerA, `select public.remove_member($1)`, [w.ownerA]), /cannot remove yourself/);
  });

  test('owner product audit trail + recall change is audited', async () => {
    await as(db, w.ownerA, `update public.products set recall_status='recall', recall_reason='test' where id=$1`, [prodA.id]);
    const acts = (await as(db, w.ownerA, `select action from public.audit_log`)).rows.map((r) => r.action);
    for (const a of ['business_created', 'member_joined', 'product_created', 'recall_changed', 'stock_adjusted']) assert.ok(acts.includes(a), a);
  });
});

// ───────────────────────────── product constraints / triggers ─────────────────────────────
describe('product constraints', () => {
  let db, w;
  before(async () => { db = await makeDb(); w = await seedWorld(db); });
  test('invalid client code rejected; valid custom code accepted; code & tenant immutable', async () => {
    await rejects(as(db, w.ownerA, `insert into public.products (code, name, expiry_date) values ('bad', 'x', current_date)`), /check constraint/);
    const p = (await as(db, w.ownerA, `insert into public.products (code, name, expiry_date) values ('FS-ABCDEF12', 'x', current_date + 1) returning id`)).rows[0];
    await as(db, w.ownerA, `update public.products set code='FS-00000001', business_id=$2, created_by=$3 where id=$1`, [p.id, w.bizB, w.ownerB]);
    const r = (await admin(db, `select code, business_id, created_by from products where id=$1`, [p.id])).rows[0];
    assert.equal(r.code, 'FS-ABCDEF12'); assert.equal(r.business_id, w.bizA); assert.equal(r.created_by, w.ownerA);
  });
  test('negative quantity and empty name rejected; duplicate barcode within a business rejected', async () => {
    await rejects(as(db, w.ownerA, `insert into public.products (name, expiry_date, quantity) values ('x', current_date, -1)`), /check constraint/);
    await rejects(as(db, w.ownerA, `insert into public.products (name, expiry_date) values ('  ', current_date)`), /check constraint/);
    await as(db, w.ownerA, `insert into public.products (name, expiry_date, barcode) values ('a', current_date, '8901')`);
    await rejects(as(db, w.ownerA, `insert into public.products (name, expiry_date, barcode) values ('b', current_date, '8901')`), /duplicate key/);
  });
  test('prefs: only own row, lead days 1..7', async () => {
    await as(db, w.empA, `update public.notification_prefs set expiry_lead_days = 5 where user_id = $1`, [w.empA]);
    await rejects(as(db, w.empA, `update public.notification_prefs set expiry_lead_days = 9 where user_id = $1`, [w.empA]), /check constraint/);
    assert.equal((await as(db, w.empA, `update public.notification_prefs set expiry_lead_days = 1 where user_id = $1 returning 1`, [w.ownerA])).rows.length, 0);
    assert.equal((await as(db, w.empA, `select count(*)::int c from public.notification_prefs`)).rows[0].c, 1);
  });
});

// ───────────────────────────── alert generation ─────────────────────────────
describe('generate_alerts', () => {
  let db, w;
  const notes = async (uid) => (await admin(db, `select n.kind, n.title, p.name, n.business_id from notifications n left join products p on p.id=n.product_id where n.user_id=$1 and n.kind<>'test' order by p.name, n.kind`, [uid])).rows;
  before(async () => {
    db = await makeDb(); w = await seedWorld(db);
    // business A matrix
    await addProduct(db, w.ownerA, { name: 'exp-10', days: -10, qty: 5, threshold: 0 });   // too old -> none
    await addProduct(db, w.ownerA, { name: 'exp-3', days: -3, qty: 5, threshold: 0 });     // expired
    await addProduct(db, w.ownerA, { name: 'exp0', days: 0, qty: 5, threshold: 0 });       // today
    await addProduct(db, w.ownerA, { name: 'exp1', days: 1, qty: 5, threshold: 0 });       // soon
    await addProduct(db, w.ownerA, { name: 'exp2', days: 2, qty: 5, threshold: 0 });       // soon (lead 2)
    await addProduct(db, w.ownerA, { name: 'exp3', days: 3, qty: 5, threshold: 0 });       // none
    await addProduct(db, w.ownerA, { name: 'zero-exp0', days: 0, qty: 0, threshold: 0 }); // qty 0: no expiry alert
    await addProduct(db, w.ownerA, { name: 'low', days: 90, qty: 4, threshold: 10 });   // low
    await addProduct(db, w.ownerA, { name: 'out', days: 90, qty: 0, threshold: 10 });   // out of stock
    await addProduct(db, w.ownerA, { name: 'fine', days: 90, qty: 50, threshold: 10 });
    // business B: its own single problem
    await addProduct(db, w.ownerB, { name: 'B-low', days: 90, qty: 1, threshold: 10 });
    // prefs: empA lead 1; empA2 expiry off; ownerA low-stock off
    await as(db, w.empA, `update public.notification_prefs set expiry_lead_days = 1 where user_id = $1`, [w.empA]);
    await as(db, w.empA2, `update public.notification_prefs set expiry_enabled = false where user_id = $1`, [w.empA2]);
    await as(db, w.ownerA, `update public.notification_prefs set low_stock_enabled = false where user_id = $1`, [w.ownerA]);
  });

  test('only service_role may run it', async () => {
    await rejects(as(db, w.ownerA, `select public.generate_alerts()`), /permission denied/i);
    await rejects(as(db, null, `select public.generate_alerts()`, [], 'anon'), /permission denied/i);
    await rejects(as(db, w.ownerA, `select * from public.claim_pending_notifications()`), /permission denied/i);
  });

  test('creates the right alerts per recipient and honors prefs / lead days', async () => {
    const n = (await svc(db, `select public.generate_alerts() n`)).rows[0].n;
    assert.ok(n > 0);
    const names = (rows, k) => rows.filter((r) => k.includes(r.kind)).map((r) => r.name).sort();
    // default lead 2: expired, today, soon(exp1, exp2) + low + out
    const emp2 = await notes(w.empA2);   // expiry off => only low-stock
    assert.deepEqual(names(emp2, ['expired', 'expiry_today', 'expiry_soon']), []);
    assert.deepEqual(names(emp2, ['low_stock']), ['low', 'out']);
    const empA = await notes(w.empA);    // lead 1 => no exp2
    assert.deepEqual(names(empA, ['expired']), ['exp-3']);
    assert.deepEqual(names(empA, ['expiry_today']), ['exp0']);
    assert.deepEqual(names(empA, ['expiry_soon']), ['exp1']);
    assert.deepEqual(names(empA, ['low_stock']), ['low', 'out']);
    const owner = await notes(w.ownerA); // low-stock off, lead 2
    assert.deepEqual(names(owner, ['low_stock']), []);
    assert.deepEqual(names(owner, ['expiry_soon']), ['exp1', 'exp2']);
    assert.deepEqual(names(owner, ['expired', 'expiry_today']), ['exp-3', 'exp0']);
    assert.ok(![...owner, ...empA].some((r) => ['exp-10', 'exp3', 'zero-exp0', 'fine'].includes(r.name)), 'old/far/zero-qty/healthy items never alert');
    assert.ok(empA.find((r) => r.name === 'out').title.startsWith('Out of stock'));
  });

  test('recipients are exactly the product\'s business; B members only get B alerts', async () => {
    for (const u of [w.ownerB, w.empB]) {
      const rows = await notes(u);
      assert.deepEqual(rows.map((r) => r.name), ['B-low']);
      assert.ok(rows.every((r) => r.business_id === w.bizB));
    }
    const leaked = (await admin(db, `select count(*)::int c from notifications n join products p on p.id=n.product_id join profiles pr on pr.id=n.user_id where p.business_id <> pr.business_id`)).rows[0].c;
    assert.equal(leaked, 0);
  });

  test('re-running creates no duplicates', async () => {
    const before = (await admin(db, `select count(*)::int c from notifications`)).rows[0].c;
    assert.equal((await svc(db, `select public.generate_alerts() n`)).rows[0].n, 0);
    assert.equal((await svc(db, `select public.generate_alerts() n`)).rows[0].n, 0);
    assert.equal((await admin(db, `select count(*)::int c from notifications`)).rows[0].c, before);
  });

  test('a user sees only their own notifications; mark read works and is scoped', async () => {
    const mine = (await as(db, w.empA, `select count(*)::int c from public.notifications`)).rows[0].c;
    assert.equal(mine, (await notes(w.empA)).length);
    assert.equal((await as(db, w.empA, `select public.mark_notifications_read(null) n`)).rows[0].n, mine);
    assert.equal((await as(db, w.empA, `select public.mark_notifications_read(null) n`)).rows[0].n, 0);
    assert.equal((await admin(db, `select count(*)::int c from notifications where user_id=$1 and read_at is null`, [w.empA2])).rows[0].c > 0, true);
    await rejects(as(db, w.empA, `update public.notifications set title='x'`), /permission denied/i);
    await rejects(as(db, w.empA, `insert into public.notifications (business_id,user_id,kind,title,dedupe_key) values ($1,$2,'test','x','k')`, [w.bizA, w.empA]), /permission denied/i);
  });

  test('claim_pending_notifications: claims once per attempt, max 3 attempts, skips sent and test', async () => {
    await admin(db, `insert into notifications (business_id,user_id,kind,title,dedupe_key) values ($1,$2,'test','t','test:1')`, [w.bizA, w.ownerA]);
    const total = (await admin(db, `select count(*)::int c from notifications where kind<>'test'`)).rows[0].c;
    const c1 = (await svc(db, `select * from public.claim_pending_notifications()`)).rows;
    assert.equal(c1.length, total);
    assert.ok(c1.every((r) => r.push_attempts === 1 && r.kind !== 'test'));
    await admin(db, `update notifications set push_sent_at = now() where id = $1`, [c1[0].id]);
    assert.equal((await svc(db, `select * from public.claim_pending_notifications()`)).rows.length, total - 1);
    await svc(db, `select * from public.claim_pending_notifications()`);
    assert.equal((await svc(db, `select * from public.claim_pending_notifications()`)).rows.length, 0, 'attempts exhausted');
  });

  test('old rows (created > 24h ago) are not claimed', async () => {
    await admin(db, `update notifications set push_attempts = 0, push_sent_at = null, created_at = now() - interval '25 hours'`);
    assert.equal((await svc(db, `select * from public.claim_pending_notifications()`)).rows.length, 0);
  });
});

describe('low-stock episodes', () => {
  let db, w, p;
  const lowAlerts = async (uid) => (await admin(db, `select count(*)::int c from notifications where user_id=$1 and kind='low_stock'`, [uid])).rows[0].c;
  before(async () => { db = await makeDb(); w = await seedWorld(db); p = await addProduct(db, w.ownerA, { name: 'Rice', qty: 20, threshold: 10 }); });
  test('no alert while healthy', async () => { await svc(db, `select public.generate_alerts()`); assert.equal(await lowAlerts(w.empA), 0); });
  test('alerts once when it drops, not again on further drops or re-runs', async () => {
    await as(db, w.empA, `select public.adjust_stock($1, -12)`, [p.id]);
    await svc(db, `select public.generate_alerts()`); assert.equal(await lowAlerts(w.empA), 1);
    await as(db, w.empA, `select public.adjust_stock($1, -3)`, [p.id]);
    await svc(db, `select public.generate_alerts()`); await svc(db, `select public.generate_alerts()`);
    assert.equal(await lowAlerts(w.empA), 1);
    assert.equal(await lowAlerts(w.ownerA), 1);
  });
  test('alerts again only after recovery and a new drop', async () => {
    await as(db, w.ownerA, `select public.adjust_stock($1, 30)`, [p.id]);          // recovered (35)
    await svc(db, `select public.generate_alerts()`); assert.equal(await lowAlerts(w.empA), 1);
    await as(db, w.empA, `select public.adjust_stock($1, -28)`, [p.id]);           // 35 -> 7: low again
    await svc(db, `select public.generate_alerts()`); assert.equal(await lowAlerts(w.empA), 2);
    assert.equal((await admin(db, `select low_stock_episode e from products where id=$1`, [p.id])).rows[0].e, 2);
  });
  test('inserting an already-low product starts at episode 1; raising the threshold can trigger a new episode', async () => {
    const q = await addProduct(db, w.ownerA, { name: 'Salt', qty: 2, threshold: 5 });
    assert.equal((await admin(db, `select low_stock_episode e from products where id=$1`, [q.id])).rows[0].e, 1);
    const r = await addProduct(db, w.ownerA, { name: 'Tea', qty: 20, threshold: 5 });
    await as(db, w.ownerA, `update public.products set low_stock_threshold = 30 where id=$1`, [r.id]);
    assert.equal((await admin(db, `select low_stock_episode e from products where id=$1`, [r.id])).rows[0].e, 1);
  });
});

describe('time zones', () => {
  test('"today" is evaluated in each business\'s own time zone', async () => {
    const db = await makeDb();
    const [ok, pk, ek, ep] = await Promise.all(['ok', 'pk', 'ek', 'ep'].map((n) => newUser(db, `${n}@t.test`)));
    await as(db, ok, `select public.create_business('Kiribati Shop', 'K', 'Pacific/Kiritimati')`);  // UTC+14
    await as(db, pk, `select public.create_business('Samoa Shop', 'S', 'Pacific/Pago_Pago')`);        // UTC-11
    const dPago = `((now() at time zone 'Pacific/Pago_Pago')::date)`;
    for (const u of [ok, pk]) await as(db, u, `insert into public.products (name, expiry_date, quantity, low_stock_threshold) values ('milk', ${dPago}, 5, 0)`);
    await svc(db, `select public.generate_alerts()`);
    const kind = async (u) => (await admin(db, `select kind from notifications where user_id=$1`, [u])).rows.map((r) => r.kind);
    assert.deepEqual(await kind(pk), ['expiry_today']);
    assert.deepEqual(await kind(ok), ['expired']);   // same calendar date is already in the past in UTC+14
  });
});

// ───────────────────────────── push subscriptions ─────────────────────────────
describe('push subscriptions', () => {
  let db, w;
  before(async () => { db = await makeDb(); w = await seedWorld(db); });
  test('save, list own, delete own only', async () => {
    await as(db, w.empA, `select public.save_push_subscription('https://fcm.example/1', 'p', 'a', 'Pixel')`);
    assert.equal((await as(db, w.empA, `select count(*)::int c from public.push_subscriptions`)).rows[0].c, 1);
    assert.equal((await as(db, w.ownerA, `select count(*)::int c from public.push_subscriptions`)).rows[0].c, 0, 'not even the owner reads employee devices');
    await as(db, w.ownerA, `select public.delete_push_subscription('https://fcm.example/1')`);
    assert.equal((await admin(db, `select count(*)::int c from push_subscriptions`)).rows[0].c, 1);
    await as(db, w.empA, `select public.delete_push_subscription('https://fcm.example/1')`);
    assert.equal((await admin(db, `select count(*)::int c from push_subscriptions`)).rows[0].c, 0);
  });
  test('same device, another account: endpoint is reassigned and the old owner loses it', async () => {
    await as(db, w.empA, `select public.save_push_subscription('https://fcm.example/shared', 'p1', 'a1', 'Pixel')`);
    await admin(db, `update push_subscriptions set fail_count = 3, last_error = 'x'`);
    await as(db, w.empB, `select public.save_push_subscription('https://fcm.example/shared', 'p2', 'a2', 'Pixel')`);
    const row = (await admin(db, `select user_id, business_id, p256dh, fail_count, last_error from push_subscriptions`)).rows;
    assert.equal(row.length, 1);
    assert.equal(row[0].user_id, w.empB); assert.equal(row[0].business_id, w.bizB);
    assert.equal(row[0].p256dh, 'p2'); assert.equal(row[0].fail_count, 0); assert.equal(row[0].last_error, null);
    assert.equal((await as(db, w.empA, `select count(*)::int c from public.push_subscriptions`)).rows[0].c, 0);
  });
  test('validation: https only, needs a business and a session', async () => {
    await rejects(as(db, w.empA, `select public.save_push_subscription('http://insecure/x', 'p', 'a', 'UA')`), /check constraint/);
    const loner = await newUser(db, 'loner@t.test');
    await rejects(as(db, loner, `select public.save_push_subscription('https://x/y', 'p', 'a', 'UA')`), /sign in/i);
    await rejects(as(db, null, `select public.save_push_subscription('https://x/y', 'p', 'a', 'UA')`), /sign in|permission/i);
  });
});

// ───────────────────────────── legacy import ─────────────────────────────
describe('import_local_products', () => {
  let db, w;
  const items = [
    { id: 'FS-8F42A91C', name: 'Tata Salt 1kg', brand: 'Tata', category: 'Pantry', barcode: '8901030001008', batch: 'BN-TS21', mfgDate: '2026-10-01', expiryDate: '2027-10-01', quantity: 180, isDemo: false },
    { id: 'FS-11111111', name: 'Demo Item', barcode: '1', expiryDate: '2027-01-01', isDemo: true },
    { id: 'FS-22222222', name: 'Ghee', barcode: '8901030001152', expiryDate: '2027-01-01', recallStatus: 'recall', recallInfo: { date: '2026-12-01', reason: 'Audit' } },
    { name: 'No Date', barcode: '2' },
    { name: '', barcode: '3', expiryDate: '2027-01-01' },
    { name: 'Bad Date', barcode: '4', expiryDate: 'not-a-date' },
    { name: 'No barcode item', batch: 'B1', expiryDate: '2027-02-02', quantity: 7 },
  ];
  before(async () => { db = await makeDb(); w = await seedWorld(db); });
  test('imports valid rows, skips demo/invalid, keeps legacy IDs and recall info', async () => {
    const r = (await as(db, w.ownerA, `select public.import_local_products($1::jsonb) r`, [JSON.stringify(items)])).rows[0].r;
    assert.deepEqual(r, { inserted: 3, skipped: 4 });
    const rows = (await as(db, w.ownerA, `select code, name, quantity, recall_status, recall_reason, recall_date::text from public.products order by name`)).rows;
    assert.deepEqual(rows.map((x) => x.name), ['Ghee', 'No barcode item', 'Tata Salt 1kg']);
    assert.equal(rows.find((x) => x.name === 'Tata Salt 1kg').code, 'FS-8F42A91C');
    const g = rows.find((x) => x.name === 'Ghee');
    assert.equal(g.recall_status, 'recall'); assert.equal(g.recall_reason, 'Audit'); assert.equal(g.recall_date, '2026-12-01');
  });
  test('idempotent: importing again inserts nothing', async () => {
    const r = (await as(db, w.ownerA, `select public.import_local_products($1::jsonb) r`, [JSON.stringify(items)])).rows[0].r;
    assert.equal(r.inserted, 0);
    assert.equal((await as(db, w.ownerA, `select count(*)::int c from public.products`)).rows[0].c, 3);
  });
  test('legacy ID collision falls back to a fresh code; demo items import only with includeDemo', async () => {
    const r = (await as(db, w.ownerB, `select public.import_local_products($1::jsonb) r`, [JSON.stringify([{ id: 'FS-8F42A91C', name: 'B Salt', barcode: 'bb', expiryDate: '2027-01-01' }, { name: 'D', barcode: 'dd', expiryDate: '2027-01-01', isDemo: true, includeDemo: true }])])).rows[0].r;
    assert.equal(r.inserted, 2);   // same legacy code is fine in a different business (unique per business)
  });
  test('size cap and non-array input rejected; employee rejected; tenant of imported rows is the caller\'s', async () => {
    await rejects(as(db, w.ownerA, `select public.import_local_products('{}'::jsonb)`), /Nothing to import/);
    await rejects(as(db, w.ownerA, `select public.import_local_products($1::jsonb)`, [JSON.stringify(Array(1001).fill({}))]), /at most 1000/);
    await rejects(as(db, w.empA, `select public.import_local_products('[]'::jsonb)`), /Only the owner/);
    assert.equal((await admin(db, `select count(*)::int c from products where business_id=$1 and name='Tata Salt 1kg'`, [w.bizB])).rows[0].c, 0);
  });
});

// ───────────────────────────── product photos ─────────────────────────────
describe('product image_path', () => {
  let db, w;
  before(async () => { db = await makeDb(); w = await seedWorld(db); });
  test('owner can attach a photo path; employee cannot; bad paths are rejected', async () => {
    const pid = (await addProduct(db, w.ownerA, { name: 'Photo test' })).id;
    const ok = `${w.bizA}/11111111-2222-3333-4444-555555555555.jpg`;
    await as(db, w.ownerA, `update products set image_path=$1 where id=$2`, [ok, pid]);
    assert.equal((await admin(db, `select image_path p from products where id=$1`, [pid])).rows[0].p, ok);
    await as(db, w.empA, `update products set image_path=null where id=$1`, [pid]);
    assert.equal((await admin(db, `select image_path p from products where id=$1`, [pid])).rows[0].p, ok, 'employee update must be a no-op');
    await rejects(as(db, w.ownerA, `update products set image_path='../../etc/passwd' where id=$1`, [pid]), /check/i);
    await as(db, w.ownerA, `update products set image_path='samples/amul-butter-500g.svg' where id=$1`, [pid]);
    assert.equal((await admin(db, `select image_path p from products where id=$1`, [pid])).rows[0].p, 'samples/amul-butter-500g.svg');
    await rejects(as(db, w.ownerA, `update products set image_path='samples/../x.svg' where id=$1`, [pid]), /check/i);
  });
});

// ───────────────────────────── events, instant alerts, clearing ─────────────────────────────
describe('inventory events and inbox', () => {
  let db, w;
  before(async () => { db = await makeDb(); w = await seedWorld(db); });
  const inbox = async (u) => (await as(db, u, `select kind, title, read_at, cleared_at from notifications where cleared_at is null order by created_at`)).rows;
  test('price must be non-negative', async () => {
    const id = (await addProduct(db, w.ownerA, { name: 'Priced' })).id;
    await as(db, w.ownerA, `update products set price=49.5 where id=$1`, [id]);
    await rejects(as(db, w.ownerA, `update products set price=-1 where id=$1`, [id]), /check/i);
  });
  test('refresh_my_alerts only fills the caller\'s shop and is idempotent', async () => {
    await addProduct(db, w.ownerA, { name: 'Old bread', qty: 5 });
    await admin(db, `update products set expiry_date = current_date - 1 where name='Old bread'`);
    const first = (await as(db, w.ownerA, `select refresh_my_alerts() n`)).rows[0].n;
    assert.ok(first >= 1);
    assert.equal((await as(db, w.ownerA, `select refresh_my_alerts() n`)).rows[0].n, 0);
    assert.ok((await inbox(w.ownerA)).some((n) => n.kind === 'expired'));
    assert.equal((await as(db, w.ownerB, `select count(*)::int c from notifications where title like '%Old bread%'`)).rows[0].c, 0, 'other shop must not see it');
    await rejects(as(db, null, `select refresh_my_alerts()`, [], 'anon'), /permission|denied/i);
  });
  test('stock change creates one aggregated stock_update; recall creates a recall alert', async () => {
    const pid = (await addProduct(db, w.ownerA, { name: 'Milk', qty: 10 })).id;
    await as(db, w.empA, `select adjust_stock($1, -3)`, [pid]);
    await as(db, w.empA, `select adjust_stock($1, -2)`, [pid]);
    const s = (await as(db, w.ownerA, `select title, body from notifications where kind='stock_update' and product_id=$1`, [pid])).rows;
    assert.equal(s.length, 1); assert.match(s[0].body, /Now 5/);
    await as(db, w.ownerA, `update products set recall_status='recall', recall_reason='Bad batch' where id=$1`, [pid]);
    const r = (await as(db, w.empA, `select body from notifications where kind='recall' and product_id=$1`, [pid])).rows;
    assert.equal(r.length, 1); assert.equal(r[0].body, 'Bad batch');
  });
  test('clearing hides notifications and refresh does not bring them back', async () => {
    const before = (await inbox(w.ownerA)).length; assert.ok(before > 0);
    await as(db, w.ownerA, `select clear_notifications()`);
    assert.equal((await inbox(w.ownerA)).length, 0);
    await as(db, w.ownerA, `select refresh_my_alerts()`);
    assert.equal((await as(db, w.ownerA, `select count(*)::int c from notifications where cleared_at is null and title like '%Old bread%'`)).rows[0].c, 0, 'cleared alert must not return');
    assert.equal((await as(db, w.empA, `select count(*)::int c from notifications where cleared_at is null`)).rows[0].c > 0, true, 'employee inbox is separate');
  });
});

// ───────────────────────────── permissions and store settings ─────────────────────────────
describe('employee permissions and settings', () => {
  let db, w, pid;
  before(async () => { db = await makeDb(); w = await seedWorld(db); pid = (await addProduct(db, w.ownerA, { name: 'Perm test', qty: 10 })).id; });
  const empId = async () => (await admin(db, `select id from profiles where business_id=$1 and role='employee' limit 1`, [w.bizA])).rows[0].id;
  test('by default employees can change stock but not edit products', async () => {
    await as(db, w.empA, `select adjust_stock($1, -1)`, [pid]);
    assert.equal((await as(db, w.empA, `update products set name='Hacked' where id=$1 returning id`, [pid])).rows.length, 0);
    await rejects(as(db, w.empA, `insert into products (name, expiry_date, quantity, low_stock_threshold, unit) values ('X', current_date, 1, 1, 'u')`), /row-level|policy/i);
  });
  test('owner can grant and revoke permissions; employee cannot', async () => {
    const e = await empId();
    await rejects(as(db, w.empA, `select set_member_permissions($1, true, true)`, [e]), /Only the owner/);
    await as(db, w.ownerA, `select set_member_permissions($1, true, true)`, [e]);
    assert.equal((await as(db, w.empA, `update products set name='Renamed' where id=$1 returning id`, [pid])).rows.length, 1);
    await as(db, w.ownerA, `select set_member_permissions($1, false, false)`, [e]);
    await rejects(as(db, w.empA, `select adjust_stock($1, 1)`, [pid]), /not allowed/);
    assert.equal((await as(db, w.empA, `update products set name='Again' where id=$1 returning id`, [pid])).rows.length, 0);
  });
  test('owner of another shop cannot change my team permissions', async () => {
    await rejects(as(db, w.ownerB, `select set_member_permissions($1, true, true)`, [await empId()]), /not found/);
  });
  test('store details and own name', async () => {
    await as(db, w.ownerA, `select update_business('Gupta Kirana', 'Asia/Kolkata')`);
    assert.equal((await as(db, w.empA, `select name from businesses`)).rows[0].name, 'Gupta Kirana');
    await rejects(as(db, w.empA, `select update_business('Mine now', 'Asia/Kolkata')`), /Only the owner/);
    await rejects(as(db, w.ownerA, `select update_business('x', 'Asia/Kolkata')`), /2 to 80/);
    await rejects(as(db, w.ownerA, `select update_business('Fine name', 'Mars/Base')`), /time zone/);
    await as(db, w.empA, `select update_my_name('Ravi K')`);
    assert.equal((await as(db, w.empA, `select display_name from profiles where id=auth.uid()`)).rows[0].display_name, 'Ravi K');
  });
});
