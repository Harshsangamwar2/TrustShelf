// UI smoke test: runs the production bundle against a MOCKED Supabase (page.route). Proves rendering, routing, role gating,
// filters, themes. It does NOT prove the real backend, real push delivery, or a real camera.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4173';
const OUT = process.env.SHOTS || './shots'; fs.mkdirSync(OUT, { recursive: true });
const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const P = (id, name, brand, exp, qty, extra = {}) => ({ id, code: 'FS-' + id.toUpperCase().padEnd(8, '0').slice(0, 8), name, brand, category: 'Grocery', barcode: '89010300' + id.length + qty, batch: 'B' + id, mfg_date: iso(-30), expiry_date: iso(exp), quantity: qty, low_stock_threshold: 10, unit: 'units', recall_status: 'none', recall_reason: null, recall_date: null, updated_at: new Date().toISOString(), ...extra });
const PRODUCTS = [P('a1', 'Amul Butter 500g', 'Amul', -2, 12), P('a2', 'Mother Dairy Curd 400g', 'Mother Dairy', 0, 20), P('a3', 'Real Mixed Fruit Juice 1L', 'Real', 2, 16), P('a4', 'Tata Salt 1kg', 'Tata', 200, 180), P('a5', 'Aashirvaad Atta 5kg', 'ITC', 120, 4), P('a6', 'Patanjali Cow Ghee 500ml', 'Patanjali', 90, 31, { recall_status: 'recall', recall_reason: 'Batch flagged during a quality audit.', recall_date: iso(-2) }), P('a7', 'Parle-G 200g', 'Parle', 60, 0), P('a8', 'Maggi 70g', 'Nestle', 45, 55)];
const NOTIFS = [
  { id: 'n1', kind: 'expired', product_id: 'a1', title: 'Expired: Amul Butter 500g', body: 'Expired 2 days ago · 12 units still in stock. Remove from shelf.', created_at: new Date().toISOString(), read_at: null },
  { id: 'n2', kind: 'low_stock', product_id: 'a5', title: 'Low stock: Aashirvaad Atta 5kg', body: 'Only 4 units left (alert below 10).', created_at: new Date(Date.now() - 3600e3).toISOString(), read_at: null },
  { id: 'n3', kind: 'expiry_soon', product_id: 'a3', title: 'Expiring soon: Real Mixed Fruit Juice 1L', body: 'Expires in 2 days · 16 units in stock.', created_at: new Date(Date.now() - 86400e3).toISOString(), read_at: new Date().toISOString() }];
const MEMBERS = [{ id: 'u1', display_name: 'Asha Sharma', role: 'owner', created_at: '2026-12-01T00:00:00Z' }, { id: 'u2', display_name: 'Ravi Kumar', role: 'employee', created_at: '2026-12-05T00:00:00Z' }];

async function mock(ctx, { role = 'owner', hasProfile = true } = {}) {
  await ctx.route('http://localhost:54321/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    const one = (req.headers()['accept'] || '').includes('pgrst.object'); const json = (b, extra = {}) => route.fulfill({ status: 200, headers: { ...h, 'content-type': 'application/json', ...extra }, body: JSON.stringify(b) });
    const rows = (arr) => json(one ? (arr[0] ?? null) : arr);
    const p = u.pathname;
    if (p.endsWith('/profiles')) { if (!hasProfile) return rows([]); return u.search.includes('id=eq.') ? rows([{ id: 'u1', business_id: 'b1', role, display_name: role === 'owner' ? 'Asha Sharma' : 'Ravi Kumar' }]) : rows(MEMBERS); }
    if (p.endsWith('/businesses')) return rows([{ id: 'b1', name: 'Sharma General Store', timezone: 'Asia/Kolkata' }]);
    if (p.endsWith('/products')) { const m = u.search.match(/id=eq\.([^&]+)/); return rows(m ? PRODUCTS.filter((x) => x.id === m[1]) : PRODUCTS); }
    if (p.endsWith('/notifications')) { if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { ...h, 'content-range': '0-1/2' } }); return json(NOTIFS); }
    if (p.endsWith('/notification_prefs')) return rows([{ user_id: 'u1', expiry_enabled: true, low_stock_enabled: true, expiry_lead_days: 2 }]);
    if (p.endsWith('/push_subscriptions')) return json([]);
    if (p.endsWith('/scans')) return json([]);
    if (p.includes('/rpc/get_join_code')) return json('7F3A9C21B8');
    if (p.includes('/rpc/adjust_stock')) return json(13);
    if (p.includes('/rpc/')) return json(1);
    if (p.includes('/functions/v1/notify')) return json({ inbox: true, subscriptions: 0, pushed: 0, failed: 0, removed: 0 });
    return json({});
  });
  await ctx.addInitScript(() => { try { localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'x.y.z', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: { id: 'u1', email: 'asha@example.com', aud: 'authenticated' } })); } catch {} });
}
let fails = 0; const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++; };

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: theme });
  await mock(ctx); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text()) && errs.push(m.text()));
  const shot = (n) => page.screenshot({ path: `${OUT}/${theme}-${n}.png` });
  await page.goto(BASE + '/'); await page.waitForSelector('text=Inventory'); await page.waitForSelector('.item');
  check((await page.locator('.item').count()) === 8, `[${theme}] inventory lists 8 products`);
  check(await page.locator('.nav .badge-dot').innerText().then((t) => t.trim() === '2').catch(() => false), `[${theme}] unread badge shows 2`);
  await shot('inventory');
  await page.click('button.filter:has-text("Expired")'); check((await page.locator('.item').count()) === 1, `[${theme}] Expired filter -> 1`);
  await page.click('button.filter:has-text("Low stock")'); check((await page.locator('.item').count()) === 2, `[${theme}] Low stock filter -> 2 (qty 4 and 0)`);
  await page.click('button.filter:has-text("All")'); await page.fill('input[type=search]', 'ghee'); check((await page.locator('.item').count()) === 1, `[${theme}] search finds ghee`);
  await page.fill('input[type=search]', ''); await page.click('a.item:has-text("Patanjali")'); await page.waitForSelector('text=Recalled product'); check(true, `[${theme}] recall banner on recalled product`); await shot('product-recalled');
  await page.goBack(); await page.click('a.item:has-text("Amul Butter")'); await page.waitForSelector('.stepper'); await page.click('button[aria-label="Add one"]'); check((await page.locator('.stepper output').innerText()) === '13', `[${theme}] stock +1 updates quantity`); check(await page.locator('canvas').count() > 0, `[${theme}] QR code rendered`); await shot('product');
  await page.goto(BASE + '/alerts'); await page.waitForSelector('text=Expired: Amul'); check((await page.locator('.item.unread').count()) === 2, `[${theme}] alerts: 2 unread`); await shot('alerts');
  await page.goto(BASE + '/settings/notifications'); await page.waitForSelector('text=This device'); await page.click('button:has-text("Send test notification")'); await page.waitForSelector('text=no device received'); check(true, `[${theme}] test button reports no device when none subscribed`); await shot('notifications');
  await page.goto(BASE + '/settings'); await page.waitForSelector('text=Appearance'); await shot('settings');
  await page.goto(BASE + '/team'); await page.waitForSelector('text=7F3A9C21B8'); check((await page.locator('.item').count()) === 2, `[${theme}] team lists 2 members`); await shot('team');
  await page.goto(BASE + '/product/new'); await page.waitForSelector('text=Add product'); await shot('add-product');
  await page.goto(BASE + '/scan'); await page.waitForSelector('text=Or type a code'); await page.waitForTimeout(800); await shot('scan');
  check(errs.length === 0, `[${theme}] no console/page errors ${errs.length ? JSON.stringify(errs.slice(0, 3)) : ''}`);
  await ctx.close();
}
{ // employee: no owner actions
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await mock(ctx, { role: 'employee' }); const page = await ctx.newPage();
  await page.goto(BASE + '/'); await page.waitForSelector('.item'); check((await page.locator('a:has-text("Add product")').count()) === 0, '[employee] no "Add product" button');
  await page.goto(BASE + '/product/new'); await page.waitForSelector('text=Owners only'); check(true, '[employee] /product/new blocked');
  await page.goto(BASE + '/team'); await page.waitForSelector('text=Owners only'); check(true, '[employee] /team blocked');
  await page.goto(BASE + '/settings'); await page.waitForSelector('text=Appearance'); check((await page.locator('a:has-text("Team")').count()) === 0, '[employee] no Team link in settings');
  await ctx.close(); }
{ // new user without a business -> onboarding; signed out -> auth
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await mock(ctx, { hasProfile: false }); const page = await ctx.newPage();
  await page.goto(BASE + '/'); await page.waitForSelector('text=Set up your shop'); await page.screenshot({ path: `${OUT}/light-onboarding.png` }); await page.click('button:has-text("I work at a shop")'); check(await page.locator('text=Join code').count() > 0, '[new user] onboarding offers join-code path'); await ctx.close();
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p2 = await c2.newPage(); await c2.route('http://localhost:54321/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await p2.goto(BASE + '/'); await p2.waitForSelector('text=Sign in'); await p2.screenshot({ path: `${OUT}/light-auth.png` }); check(true, '[signed out] auth screen'); await c2.close(); }
{ const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' }); await mock(ctx); const page = await ctx.newPage(); await page.goto(BASE + '/'); await page.waitForSelector('.item'); await page.screenshot({ path: `${OUT}/desktop-inventory.png` }); check((await page.locator('.nav').evaluate((e) => getComputedStyle(e).position)) === 'sticky', '[desktop] sidebar nav at >=900px'); await ctx.close(); }
await browser.close(); console.log(fails ? `\n${fails} FAILED` : '\nAll UI smoke checks passed'); process.exit(fails ? 1 : 0);
