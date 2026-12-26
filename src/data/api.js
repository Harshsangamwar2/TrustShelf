import { fallbackArt } from './art.js';
import { createClient } from '@supabase/supabase-js';
import { resizeToJpeg } from '../image.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const configured = Boolean(url && key);
const sb = configured ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

// Turn database/auth errors into messages a shopkeeper can act on.
function fail(error, fallback = 'Something went wrong. Please try again.') {
  const raw = (error && error.message) || '';
  const map = [
    [/Invalid login credentials/i, 'Wrong email or password.'],
    [/User already registered/i, 'An account with this email already exists. Sign in instead.'],
    [/Password should be at least/i, 'Use a password with at least 6 characters.'],
    [/rate limit|too many/i, 'Too many attempts. Wait a minute and try again.'],
    [/Failed to fetch|NetworkError|Load failed/i, 'No connection. Check your internet and try again.'],
    [/duplicate key.*barcode|products_business_barcode_uq/i, 'A product with this barcode already exists.'],
  ];
  for (const [re, msg] of map) if (re.test(raw)) return new Error(msg);
  // RPC raise exception texts are written for people; show them. Hide SQL internals.
  if (raw && !/violates|syntax|relation|column|permission denied|row-level|jwt|PGRST/i.test(raw)) return new Error(raw);
  if (/row-level|permission denied/i.test(raw)) return new Error('You do not have permission to do that.');
  return new Error(fallback);
}
async function run(p, fallback) { const { data, error } = await p; if (error) throw fail(error, fallback); return data; }

const toProduct = (r) => r && ({
  id: r.id, code: r.code, name: r.name, brand: r.brand || '', category: r.category || '', barcode: r.barcode || '',
  batch: r.batch || '', mfgDate: r.mfg_date || '', expiryDate: r.expiry_date, quantity: r.quantity,
  imagePath: r.image_path || '', imageUrl: !r.image_path ? '' : r.image_path.startsWith('samples/') ? '/' + r.image_path : sb ? sb.storage.from('product-images').getPublicUrl(r.image_path).data.publicUrl : '',
  artUrl: fallbackArt(r.name, r.category, r.brand), lowStockThreshold: r.low_stock_threshold, unit: r.unit, recallStatus: r.recall_status, price: r.price == null ? '' : Number(r.price),
  recallReason: r.recall_reason || '', recallDate: r.recall_date || '', updatedAt: r.updated_at,
});
const fromProduct = (f) => {
  const o = {};
  const map = { name: 'name', brand: 'brand', category: 'category', barcode: 'barcode', batch: 'batch', mfgDate: 'mfg_date', expiryDate: 'expiry_date',
    quantity: 'quantity', lowStockThreshold: 'low_stock_threshold', unit: 'unit', recallStatus: 'recall_status', recallReason: 'recall_reason', recallDate: 'recall_date', imagePath: 'image_path', price: 'price' };
  for (const [k, col] of Object.entries(map)) if (k in f) {
    let v = f[k];
    if (['mfg_date', 'recall_date', 'image_path', 'barcode', 'brand', 'category', 'batch', 'recall_reason', 'price'].includes(col) && v === '') v = null;
    if (['quantity', 'low_stock_threshold'].includes(col)) v = Number.parseInt(v, 10) || 0;
    o[col] = v;
  }
  return o;
};

const refreshAlerts = async () => { try { await sb.rpc('refresh_my_alerts'); } catch { /* alerts also refresh on the schedule */ } };
const api = {
  auth: {
    async getSession() { if (!sb) return null; const { data } = await sb.auth.getSession(); return data.session; },
    onAuthChange(cb) { if (!sb) return () => {}; const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s)); return () => data.subscription.unsubscribe(); },
    // Accounts are created and confirmed by the `signup` function, so no email link is needed; then we sign in.
    async signUp(email, password) {
      let res;
      try {
        res = await fetch(`${url}/functions/v1/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ email, password }) });
      } catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
      if (res.status === 409) throw new Error('An account with this email already exists. Choose Sign in instead.');
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'Could not create the account. Try again.'); }
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw fail(error);
      return data.session;
    },
    // No login screen: each device silently gets its own private shop account. The credentials stay in this browser only.
    async autoStart() {
      if (!sb) return null;
      let id = null; try { id = JSON.parse(localStorage.getItem('ts_device') || 'null'); } catch {}
      if (id && id.email && id.password) { const { data, error } = await sb.auth.signInWithPassword(id); if (!error) return data.session; }
      const rnd = () => { const b = new Uint8Array(18); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); };
      const fresh = { email: `device-${rnd().slice(0, 20)}@users.trustshelf.app`, password: rnd() };
      const session = await api.auth.signUp(fresh.email, fresh.password);
      try { localStorage.setItem('ts_device', JSON.stringify(fresh)); } catch {}
      return session;
    },
    async signIn(email, password) { const { data, error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw fail(error); return data.session; },
    async signOut() { await sb.auth.signOut(); },
  },
  me: {
    async get() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return { user: null, profile: null, business: null };
      const { data: profile, error } = await sb.from('profiles').select('id,business_id,role,display_name,can_adjust_stock,can_edit_products').eq('id', session.user.id).maybeSingle();
      if (error) throw fail(error);
      if (!profile) return { user: session.user, profile: null, business: null };
      const { data: business } = await sb.from('businesses').select('id,name,timezone').eq('id', profile.business_id).maybeSingle();
      return { user: session.user, profile: { id: profile.id, role: profile.role, displayName: profile.display_name, canAdjustStock: profile.can_adjust_stock !== false, canEditProducts: !!profile.can_edit_products }, business };
    },
    createBusiness: ({ businessName, displayName, timezone }) => run(sb.rpc('create_business', { p_business_name: businessName, p_display_name: displayName, p_timezone: timezone || 'Asia/Kolkata' })),
    claimOwner: () => run(sb.rpc('claim_owner')),
    joinBusiness: ({ joinCode, displayName }) => run(sb.rpc('join_business', { p_join_code: joinCode, p_display_name: displayName })),
  },
  team: {
    async listMembers() { const d = await run(sb.from('profiles').select('id,display_name,role,created_at,can_adjust_stock,can_edit_products').order('created_at')); return d.map((m) => ({ id: m.id, displayName: m.display_name, role: m.role, canAdjustStock: m.can_adjust_stock !== false, canEditProducts: !!m.can_edit_products, joinedAt: m.created_at })); },
    getJoinCode: () => run(sb.rpc('get_join_code')),
    rotateJoinCode: () => run(sb.rpc('rotate_join_code')),
    removeMember: (id) => run(sb.rpc('remove_member', { p_user_id: id })),
    setPermissions: (id, { canAdjustStock, canEditProducts }) => run(sb.rpc('set_member_permissions', { p_user_id: id, p_adjust_stock: canAdjustStock, p_edit_products: canEditProducts })),
    updateStore: ({ name, timezone }) => run(sb.rpc('update_business', { p_name: name, p_timezone: timezone })),
    updateMyName: (name) => run(sb.rpc('update_my_name', { p_name: name })),
  },
  products: {
    async list() { return (await run(sb.from('products').select('*').order('expiry_date'))).map(toProduct); },
    async get(id) { return toProduct(await run(sb.from('products').select('*').eq('id', id).maybeSingle())); },
    async findByCode(v) {
      const code = String(v || '').trim();
      const d = await run(sb.from('products').select('*').or(`code.eq.${code.toUpperCase().replace(/[^A-Z0-9-]/g, '')},barcode.eq.${code.replace(/[^A-Za-z0-9-]/g, '')}`).limit(1));
      return toProduct(d[0]) || null;
    },
    async create(f) { const r = toProduct(await run(sb.from('products').insert(fromProduct(f)).select().single())); await refreshAlerts(); return r; },
    async update(id, f) { const r = toProduct(await run(sb.from('products').update(fromProduct(f)).eq('id', id).select().single())); await refreshAlerts(); return r; },
    async search(q) { const t = String(q || '').trim().replace(/[%,()]/g, ' ').slice(0, 60); if (t.length < 2) return []; return (await run(sb.from('products').select('*').or(`name.ilike.%${t}%,brand.ilike.%${t}%`).order('name').limit(8))).map(toProduct); },
    async remove(id) {
      const row = await run(sb.from('products').select('image_path').eq('id', id).maybeSingle());
      await run(sb.from('products').delete().eq('id', id));
      if (row?.image_path && !row.image_path.startsWith('samples/')) sb.storage.from('product-images').remove([row.image_path]).catch(() => {}); // best effort
    },
    // Owner only (enforced by storage policy). Returns { path, url }; the path is saved on the product with create/update.
    async uploadImage(file, businessId) {
      const blob = await resizeToJpeg(file);
      const path = `${businessId}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from('product-images').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (error) throw new Error(/row-level|policy|permission/i.test(error.message) ? 'Only the owner can add product photos.' : 'The photo could not be uploaded. Check your connection and try again.');
      return { path, url: sb.storage.from('product-images').getPublicUrl(path).data.publicUrl };
    },
    removeImageFile: (path) => sb.storage.from('product-images').remove([path]).catch(() => {}),
    async adjustStock(id, delta) { const v = await run(sb.rpc('adjust_stock', { p_product_id: id, p_delta: delta })); await refreshAlerts(); return v; },
    // Starter products for a brand-new shop (owner only). Pictures ship with the app.
    async seedSamples(samples) {
      const day = (d) => { const t = new Date(Date.now() + d * 86400000); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
      const rows = samples.map((x) => ({ name: x.name, brand: x.brand, category: x.category, price: x.price, expiry_date: day(x.expIn), mfg_date: day(-40), quantity: x.quantity, low_stock_threshold: x.low, unit: x.unit, image_path: x.image, ...(x.recall ? { recall_status: 'recall', recall_reason: x.recall, recall_date: day(0) } : {}) }));
      const made = await run(sb.from('products').insert(rows).select('id,name'));
      const m = made.find((x) => x.name.startsWith('Maggi'));
      if (m) await run(sb.rpc('adjust_stock', { p_product_id: m.id, p_delta: 24 })); // a real stock event for the inbox
      await refreshAlerts();
      return rows.length;
    },
    importLocal: (items) => run(sb.rpc('import_local_products', { p_items: items })),
  },
  scans: {
    async record({ code, productId, found, method }) { await run(sb.from('scans').insert({ code, product_id: productId || null, found, method })); },
    async list({ limit = 50 } = {}) { return run(sb.from('scans').select('id,code,found,method,created_at,product_id,user_id').order('created_at', { ascending: false }).limit(limit)); },
  },
  notifications: {
    async list({ limit = 60 } = {}) { return run(sb.from('notifications').select('id,kind,product_id,title,body,created_at,read_at').is('cleared_at', null).order('created_at', { ascending: false }).limit(limit)); },
    async unreadCount() { const { count, error } = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).is('cleared_at', null); if (error) throw fail(error); return count || 0; },
    markRead: (ids) => run(sb.rpc('mark_notifications_read', { p_ids: ids })),
    clear: (ids) => run(sb.rpc('clear_notifications', { p_ids: ids || null })),
    refresh: () => refreshAlerts(),
  },
  prefs: {
    async get() {
      const { data: { session } } = await sb.auth.getSession();
      const d = await run(sb.from('notification_prefs').select('*').eq('user_id', session.user.id).maybeSingle());
      return d ? { expiryEnabled: d.expiry_enabled, lowStockEnabled: d.low_stock_enabled, expiryLeadDays: d.expiry_lead_days } : { expiryEnabled: true, lowStockEnabled: true, expiryLeadDays: 2 };
    },
    async save(p) {
      const { data: { session } } = await sb.auth.getSession();
      await run(sb.from('notification_prefs').upsert({ user_id: session.user.id, expiry_enabled: p.expiryEnabled, low_stock_enabled: p.lowStockEnabled, expiry_lead_days: p.expiryLeadDays, updated_at: new Date().toISOString() }));
    },
  },
  push: {
    saveSubscription: ({ endpoint, p256dh, auth, userAgent }) => run(sb.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_user_agent: userAgent })),
    deleteSubscription: (endpoint) => run(sb.rpc('delete_push_subscription', { p_endpoint: endpoint })),
    async listMine() { return run(sb.from('push_subscriptions').select('endpoint,user_agent,created_at,last_success_at,last_error')); },
    async sendTest() {
      const { data: { session } } = await sb.auth.getSession();
      let res;
      try {
        res = await fetch(`${url}/functions/v1/notify`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: key }, body: JSON.stringify({ action: 'test' }) });
      } catch { throw new Error('No connection. Check your internet and try again.'); }
      if (!res.ok) throw new Error(res.status === 404 ? 'The notification service is not deployed yet.' : 'The notification service returned an error. Try again shortly.');
      return res.json();
    },
  },
};
export default api;
