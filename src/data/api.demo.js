// In-memory demo backend. Same shape as api.js. Used only for the interactive preview build; no network, nothing persists.
import { resizeToJpeg, blobToDataUrl } from '../image.js';
export const configured = true;
const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const now = () => new Date().toISOString();

import { art } from './art.js';
import { SAMPLES } from './samples.js';
let seq = 100;
const hex = () => (0xA0000000 + (seq++ * 7919)).toString(16).toUpperCase().slice(0, 8).padEnd(8, '0');
const KEY = 'ts_demo_v3';
const state = {
  role: 'owner', hasProfile: true, session: { user: { id: 'u1', email: 'asha@sharmastore.in' } },
  business: { id: 'b1', name: 'Sharma General Store', timezone: 'Asia/Kolkata' },
  joinCode: '7F3A9C21B8',
  members: [{ id: 'u1', displayName: 'Asha Sharma', role: 'owner', joinedAt: '2026-12-01T00:00:00Z' }, { id: 'u2', displayName: 'Ravi Kumar', role: 'employee', canAdjustStock: true, canEditProducts: false, joinedAt: '2026-12-05T00:00:00Z' }],
  products: SAMPLES.map((x, i) => ({ id: 'p' + (100 + i), code: 'FS-' + hex(), name: x.name, brand: x.brand, category: x.category, barcode: '', batch: '', mfgDate: iso(-40), expiryDate: iso(x.expIn), quantity: x.quantity, imagePath: '', imageUrl: art(x.shape, x.hue, x.name, x.unit), lowStockThreshold: x.low, unit: x.unit, price: x.price, recallStatus: x.recall ? 'recall' : 'none', recallReason: x.recall || '', recallDate: x.recall ? iso(0) : '', updatedAt: now() })),
  notifs: [], keys: [], scans: [], prefs: { expiryEnabled: true, lowStockEnabled: true, expiryLeadDays: 2 },
};
const P = state.products;
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ products: state.products, notifs: state.notifs, keys: state.keys })); } catch { /* preview only */ } };
const addN = (kind, p, title, body, key, ageH = 0) => { if (state.keys.includes(key)) return false; state.keys.push(key); state.notifs.unshift({ id: 'n' + seq++, kind, product_id: p.id, title, body, created_at: new Date(Date.now() - ageH * 3600e3).toISOString(), read_at: null }); return true; };
const dleft = (p) => Math.round((new Date(p.expiryDate + 'T00:00:00') - new Date(new Date().toDateString())) / 86400000);
const gen = () => { // same rules as the server: expired (7 days back), expiring within the lead time, low stock, recalls
  P.forEach((p) => { const d = dleft(p);
    if (state.prefs.expiryEnabled && p.quantity > 0 && d >= -7 && d <= state.prefs.expiryLeadDays) {
      if (d < 0) addN('expired', p, 'Expired: ' + p.name, `Expired ${-d} ${d === -1 ? 'day' : 'days'} ago · ${p.quantity} ${p.unit} still in stock. Take it off the shelf.`, 'x:' + p.id + p.expiryDate, 2 + (p.id.length % 5));
      else if (d === 0) addN('expiry_today', p, 'Expires today: ' + p.name, `${p.quantity} ${p.unit} in stock. Sell or remove today.`, 't:' + p.id + p.expiryDate, 3);
      else addN('expiry_soon', p, `Expiring in ${d} ${d === 1 ? 'day' : 'days'}: ${p.name}`, `${p.quantity} ${p.unit} in stock.`, 's:' + p.id + p.expiryDate, 4);
    }
    if (state.prefs.lowStockEnabled && p.lowStockThreshold > 0 && p.quantity < p.lowStockThreshold) addN('low_stock', p, (p.quantity === 0 ? 'Out of stock: ' : 'Low stock: ') + p.name, p.quantity === 0 ? 'No units left. Reorder now.' : `Only ${p.quantity} ${p.unit} left (alert level ${p.lowStockThreshold}).`, 'l:' + p.id + ':' + (p.quantity === 0 ? 0 : 1), 1);
    if (p.recallStatus === 'recall') addN('recall', p, 'Recall: ' + p.name, p.recallReason || 'This product has been recalled. Do not sell it.', 'r:' + p.id, 8);
  }); persist(); };
const stockEvent = (p, before) => { const key = 'k:' + p.id; const ex = state.notifs.find((n) => n.dedupe === key);
  const title = 'Stock updated: ' + p.name, body = `Now ${p.quantity} ${p.unit} (was ${before}).`;
  if (ex) Object.assign(ex, { title, body, created_at: now(), read_at: null }); else state.notifs.unshift({ id: 'n' + seq++, dedupe: key, kind: 'stock_update', product_id: p.id, title, body, created_at: now(), read_at: null }); };
try { const sv = JSON.parse(localStorage.getItem(KEY) || 'null'); if (sv && sv.products) Object.assign(state, sv); } catch { /* ignore */ }
if (!state.keys.length) { gen(); const m = P.find((x) => x.name.startsWith('Maggi')); const b = m.quantity; m.quantity += 24; stockEvent(m, b); persist(); }
const listeners = new Set();
const emit = () => listeners.forEach((f) => f(state.session));
const wait = (v) => new Promise((r) => setTimeout(() => r(v), 120));
const clone = (o) => (o ? JSON.parse(JSON.stringify(o)) : o);
const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const owner = () => need(state.role === 'owner', 'You do not have permission to do that.');


export const demo = { reset() { state.role = 'owner'; state.hasProfile = false; state.session = { user: { id: 'u1', email: 'device@local' } }; }, setRole(r) { state.role = r; state.hasProfile = true; state.session = { user: { id: r === 'owner' ? 'u1' : 'u2', email: r === 'owner' ? 'asha@sharmastore.in' : 'ravi@sharmastore.in' } }; } };

const api = {
  auth: {
    getSession: () => wait(state.session),
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async signUp(email) { state.session = { user: { id: 'u9', email } }; state.hasProfile = false; setTimeout(emit, 0); return state.session; },
    async signIn(email) { state.session = { user: { id: state.role === 'owner' ? 'u1' : 'u2', email } }; state.hasProfile = true; setTimeout(emit, 0); return state.session; },
    async signOut() { state.session = null; emit(); },
  },
  me: {
    async get() {
      if (!state.session) return { user: null, profile: null, business: null };
      if (!state.hasProfile) return wait({ user: state.session.user, profile: null, business: null });
      return wait({ user: state.session.user, profile: { id: state.session.user.id, role: state.role, displayName: state.role === 'owner' ? (state.ownerName || 'Asha Sharma') : 'Ravi Kumar', canAdjustStock: true, canEditProducts: false }, business: clone(state.business) });
    },
    async createBusiness({ businessName }) { state.role = 'owner'; state.business = { ...state.business, name: businessName || 'My Shop' }; state.hasProfile = true; return wait(state.business.id); },
    async claimOwner() { state.role = 'owner'; return wait(true); },
    async joinBusiness() { state.role = 'employee'; state.hasProfile = true; return wait(state.business.id); },
  },
  team: {
    listMembers: () => wait(clone(state.members)),
    getJoinCode: () => { owner(); return wait(state.joinCode); },
    rotateJoinCode: () => { owner(); state.joinCode = Math.random().toString(16).slice(2, 12).toUpperCase().padEnd(10, '0'); return wait(state.joinCode); },
    setPermissions: (id, p) => { owner(); state.members = state.members.map((m) => (m.id === id ? { ...m, ...p } : m)); return wait(true); },
    updateStore: ({ name, timezone }) => { owner(); state.business = { ...state.business, name, timezone }; return wait(true); },
    updateMyName: (name) => { state.ownerName = name; return wait(true); },
    removeMember: (id) => { owner(); state.members = state.members.filter((m) => m.id !== id); return wait(true); },
  },
  products: {
    list: () => wait(clone(P)),
    get: (id) => wait(clone(P.find((p) => p.id === id) || null)),
    findByCode: (v) => { const c = String(v || '').trim().toUpperCase(); return wait(clone(P.find((p) => p.code === c || p.barcode === c) || null)); },
    async create(f) { owner(); const p = { id: 'p' + seq, imageUrl: f.imagePath || '', code: 'FS-' + hex(), barcode: '', batch: '', mfgDate: '', brand: '', category: '', recallStatus: 'none', recallReason: '', recallDate: '', updatedAt: now(), ...f, quantity: Number(f.quantity) || 0, lowStockThreshold: Number(f.lowStockThreshold) || 0 }; P.unshift(p); gen(); return wait(clone(p)); },
    async update(id, f) { owner(); const p = P.find((x) => x.id === id); Object.assign(p, f, { imageUrl: f.imagePath || '', quantity: Number(f.quantity ?? p.quantity), lowStockThreshold: Number(f.lowStockThreshold ?? p.lowStockThreshold), updatedAt: now() }); gen(); return wait(clone(p)); },
    async remove(id) { owner(); const i = P.findIndex((x) => x.id === id); if (i >= 0) P.splice(i, 1); persist(); return wait(true); },
    async adjustStock(id, delta) { const p = P.find((x) => x.id === id); const b = p.quantity; need(b + delta >= 0, 'Stock cannot go below zero.'); p.quantity = b + delta; stockEvent(p, b); gen(); return wait(p.quantity); },
    seedSamples: () => wait(0),
    search: (q) => { const t = String(q || '').toLowerCase().trim(); return wait(t.length < 2 ? [] : clone(P.filter((p) => (p.name + ' ' + p.brand).toLowerCase().includes(t)).slice(0, 8))); },
    importLocal: () => wait({ inserted: 0, skipped: 0 }),
    async uploadImage(file) { owner(); const blob = await resizeToJpeg(file); const url = await blobToDataUrl(blob); return { path: url, url }; },
    removeImageFile: () => Promise.resolve(),
  },
  scans: {
    async record({ code, productId, found, method }) { state.scans.unshift({ id: 's' + seq++, code, found, method, product_id: productId || null, created_at: now() }); },
    list: () => wait(clone(state.scans)),
  },
  notifications: {
    list: () => wait(clone(state.notifs)),
    unreadCount: () => Promise.resolve(state.notifs.filter((n) => !n.read_at).length),
    async markRead(ids) { state.notifs.forEach((n) => { if (!ids || ids.includes(n.id)) n.read_at = n.read_at || now(); }); persist(); return wait(1); },
    async clear(ids) { state.notifs = ids ? state.notifs.filter((n) => !ids.includes(n.id)) : []; persist(); return wait(1); },
    refresh: () => { gen(); return wait(0); },
  },
  prefs: { get: () => wait({ ...state.prefs }), async save(p) { state.prefs = { ...p }; } },
  push: {
    saveSubscription: () => wait(true), deleteSubscription: () => wait(true), listMine: () => wait([]),
    sendTest: () => wait({ inbox: true, subscriptions: 0, pushed: 0, failed: 0, removed: 0 }),
  },
};
export default api;
