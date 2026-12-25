// In-memory demo backend. Same shape as api.js. Used only for the interactive preview build; no network, nothing persists.
import { resizeToJpeg, blobToDataUrl } from '../image.js';
export const configured = true;
const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const now = () => new Date().toISOString();

import { art } from './art.js';
let seq = 100;
const hex = () => (0xA0000000 + (seq++ * 7919)).toString(16).toUpperCase().slice(0, 8).padEnd(8, '0');
const mk = (name, brand, category, expIn, qty, low, unit, extra = {}) => ({ imagePath: '', imageUrl: art(extra.shape || 'pouch', extra.hue ?? 210, name, unit), id: 'p' + seq, code: 'FS-' + hex(), name, brand, category, barcode: '8901' + String(100000000 + seq * 137).slice(0, 9), batch: 'B' + (2600 + seq), mfgDate: iso(-40), expiryDate: iso(expIn), quantity: qty, lowStockThreshold: low, unit, recallStatus: 'none', recallReason: '', recallDate: '', updatedAt: now(), ...extra });
const state = {
  role: 'owner', hasProfile: true, session: { user: { id: 'u1', email: 'asha@sharmastore.in' } },
  business: { id: 'b1', name: 'Sharma General Store', timezone: 'Asia/Kolkata' },
  joinCode: '7F3A9C21B8',
  members: [{ id: 'u1', displayName: 'Asha Sharma', role: 'owner', joinedAt: '2026-12-01T00:00:00Z' }, { id: 'u2', displayName: 'Ravi Kumar', role: 'employee', joinedAt: '2026-12-05T00:00:00Z' }],
  products: [
    mk('Amul Butter 500g', 'Amul', 'Dairy', -2, 12, 10, 'packs', { shape: 'box', hue: 48 }), mk('Mother Dairy Curd 400g', 'Mother Dairy', 'Dairy', 0, 20, 8, 'cups', { shape: 'cup', hue: 200 }),
    mk('Real Mixed Fruit Juice 1L', 'Real', 'Beverages', 2, 16, 6, 'packs', { shape: 'carton', hue: 24 }), mk('Britannia Bread 400g', 'Britannia', 'Bakery', 3, 14, 10, 'loaves', { shape: 'bread', hue: 34 }),
    mk('Amul Taaza Milk 1L', 'Amul', 'Dairy', 1, 40, 20, 'packs', { shape: 'pouch', hue: 210 }), mk('Tata Salt 1kg', 'Tata', 'Staples', 200, 180, 30, 'packs', { shape: 'pouch', hue: 220 }),
    mk('Aashirvaad Atta 5kg', 'ITC', 'Staples', 120, 4, 10, 'bags', { shape: 'sack', hue: 38 }), mk('Fortune Sunflower Oil 1L', 'Fortune', 'Staples', 150, 26, 10, 'bottles', { shape: 'bottle', hue: 45 }),
    mk('Patanjali Cow Ghee 500ml', 'Patanjali', 'Dairy', 90, 31, 8, 'jars', { shape: 'jar', hue: 40, recallStatus: 'recall', recallReason: 'Batch flagged during a quality audit.', recallDate: iso(-2) }),
    mk('Parle-G 200g', 'Parle', 'Snacks', 60, 0, 25, 'packs', { shape: 'box', hue: 18 }), mk('Maggi Masala 70g', 'Nestle', 'Snacks', 45, 55, 30, 'packs', { shape: 'pouch', hue: 8 }), mk('Tata Tea Gold 500g', 'Tata', 'Beverages', 210, 18, 8, 'packs', { shape: 'box', hue: 350 }),
    mk('Paneer 200g', 'Amul', 'Dairy', 4, 9, 8, 'packs', { shape: 'box', hue: 150 }), mk('Cheese Slices 200g', 'Amul', 'Dairy', 70, 22, 10, 'packs', { shape: 'box', hue: 52 }),
    mk('Lassi 200ml', 'Mother Dairy', 'Dairy', 5, 34, 15, 'cups', { shape: 'cup', hue: 330 }), mk('Toned Milk 500ml', 'Mother Dairy', 'Dairy', 1, 6, 15, 'packs', { shape: 'pouch', hue: 195 }),
    mk('Toor Dal 1kg', 'Tata Sampann', 'Staples', 240, 42, 12, 'packs', { shape: 'pouch', hue: 46 }), mk('Basmati Rice 5kg', 'India Gate', 'Staples', 300, 11, 8, 'bags', { shape: 'sack', hue: 90 }),
    mk('Sugar 1kg', 'Madhur', 'Staples', 360, 75, 25, 'packs', { shape: 'pouch', hue: 200 }), mk('Chana Besan 500g', 'Tata Sampann', 'Staples', 180, 28, 10, 'packs', { shape: 'pouch', hue: 42 }),
    mk('Mustard Oil 1L', 'Patanjali', 'Staples', 200, 3, 8, 'bottles', { shape: 'bottle', hue: 62 }), mk('Turmeric Powder 200g', 'Everest', 'Spices', 270, 40, 12, 'packs', { shape: 'box', hue: 40 }),
    mk('Red Chilli Powder 200g', 'Everest', 'Spices', 270, 36, 12, 'packs', { shape: 'box', hue: 4 }), mk('Garam Masala 100g', 'MDH', 'Spices', 260, 25, 10, 'packs', { shape: 'box', hue: 14 }),
    mk('Good Day Cashew 100g', 'Britannia', 'Snacks', 55, 48, 20, 'packs', { shape: 'box', hue: 28 }), mk('Lays Classic 52g', 'Lays', 'Snacks', 40, 60, 25, 'packs', { shape: 'pouch', hue: 55 }),
    mk('Kurkure Masala 90g', 'Kurkure', 'Snacks', 38, 52, 25, 'packs', { shape: 'pouch', hue: 25 }), mk('Oreo Biscuits 120g', 'Cadbury', 'Snacks', 75, 7, 15, 'packs', { shape: 'box', hue: 230 }),
    mk('Coca-Cola 750ml', 'Coca-Cola', 'Beverages', 110, 44, 18, 'bottles', { shape: 'bottle', hue: 358 }), mk('Frooti Mango 600ml', 'Parle Agro', 'Beverages', 100, 30, 12, 'bottles', { shape: 'carton', hue: 36 }),
    mk('Bru Instant Coffee 100g', 'Bru', 'Beverages', 330, 14, 8, 'jars', { shape: 'jar', hue: 20 }), mk('Dettol Soap 125g', 'Dettol', 'Personal care', 700, 66, 20, 'bars', { shape: 'box', hue: 130 }),
    mk('Surf Excel 1kg', 'Surf Excel', 'Household', 600, 19, 10, 'packs', { shape: 'pouch', hue: 215 }), mk('Colgate Toothpaste 150g', 'Colgate', 'Personal care', 500, 2, 10, 'tubes', { shape: 'box', hue: 0 }),
        mk('Kissan Tomato Ketchup 500g', 'Kissan', 'Staples', 160, 24, 8, 'bottles', { shape: 'bottle', hue: 2 }), mk('Haldiram Aloo Bhujia 200g', 'Haldiram', 'Snacks', 80, 33, 12, 'packs', { shape: 'pouch', hue: 20 }),
    mk('Sprite 750ml', 'Coca-Cola', 'Beverages', 120, 28, 12, 'bottles', { shape: 'bottle', hue: 140 }), mk('Thums Up Can 300ml', 'Coca-Cola', 'Beverages', 150, 46, 18, 'cans', { shape: 'can', hue: 215 }),
    mk('Kellogg\'s Corn Flakes 475g', 'Kellogg\'s', 'Breakfast', 130, 17, 8, 'boxes', { shape: 'box', hue: 8 }), mk('Poha Thick 500g', 'Tata Sampann', 'Breakfast', 140, 21, 8, 'packs', { shape: 'pouch', hue: 48 }),
    mk('Suji Rawa 500g', 'Aashirvaad', 'Breakfast', 120, 5, 8, 'packs', { shape: 'pouch', hue: 36 }), mk('Dabur Honey 250g', 'Dabur', 'Breakfast', 400, 15, 6, 'jars', { shape: 'jar', hue: 34 }),
    mk('Vim Dishwash Gel 500ml', 'Vim', 'Household', 500, 23, 8, 'bottles', { shape: 'bottle', hue: 120 }), mk('Harpic Toilet Cleaner 500ml', 'Harpic', 'Household', 600, 18, 8, 'bottles', { shape: 'bottle', hue: 195 }),
    mk('Lifebuoy Soap 125g', 'Lifebuoy', 'Personal care', 650, 58, 20, 'bars', { shape: 'box', hue: 358 }), mk('Sona Masoori Rice 10kg', 'Local mill', 'Staples', 330, 9, 4, 'bags', { shape: 'sack', hue: 28 }),
    mk('Eggs Tray (30)', 'Local farm', 'Dairy', 6, 8, 5, 'trays', { shape: 'tray', hue: 30 }), mk('Brown Bread 400g', 'Harvest Gold', 'Bakery', -1, 10, 8, 'loaves', { shape: 'bread', hue: 24 }),
  ],
  notifs: [], scans: [], prefs: { expiryEnabled: true, lowStockEnabled: true, expiryLeadDays: 2 },
};
const P = state.products;
const byName = (n) => P.find((p) => p.name.startsWith(n));
const addN = (kind, p, title, body, ageH = 0, read = false) => state.notifs.unshift({ id: 'n' + seq++, kind, product_id: p.id, title, body, created_at: new Date(Date.now() - ageH * 3600e3).toISOString(), read_at: read ? now() : null });
addN('expired', byName('Brown Bread'), 'Expired: Brown Bread 400g', 'Expired yesterday · 10 loaves still in stock. Remove from shelf.', 5);
addN('low_stock', byName('Colgate'), 'Low stock: Colgate Toothpaste 150g', 'Only 2 tubes left (alert below 10).', 6);
addN('low_stock', byName('Mustard'), 'Low stock: Mustard Oil 1L', 'Only 3 bottles left (alert below 8).', 6, true);
addN('expiry_soon', byName('Real'), 'Expiring soon: Real Mixed Fruit Juice 1L', 'Expires in 2 days · 16 packs in stock.', 26, true);
addN('low_stock', byName('Aashirvaad'), 'Low stock: Aashirvaad Atta 5kg', 'Only 4 bags left (alert below 10).', 1);
addN('expired', byName('Amul Butter'), 'Expired: Amul Butter 500g', 'Expired 2 days ago · 12 packs still in stock. Remove from shelf.', 0.2);
const listeners = new Set();
const emit = () => listeners.forEach((f) => f(state.session));
const wait = (v) => new Promise((r) => setTimeout(() => r(v), 120));
const clone = (o) => (o ? JSON.parse(JSON.stringify(o)) : o);
const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const owner = () => need(state.role === 'owner', 'You do not have permission to do that.');
const lowCheck = (p, before) => { if (state.prefs.lowStockEnabled && before > p.lowStockThreshold && p.quantity <= p.lowStockThreshold && p.quantity > 0) addN('low_stock', p, 'Low stock: ' + p.name, `Only ${p.quantity} ${p.unit} left (alert below ${p.lowStockThreshold}).`); };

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
      return wait({ user: state.session.user, profile: { id: state.session.user.id, role: state.role, displayName: state.role === 'owner' ? 'Asha Sharma' : 'Ravi Kumar' }, business: clone(state.business) });
    },
    async createBusiness({ businessName }) { state.role = 'owner'; state.business = { ...state.business, name: businessName || 'My Shop' }; state.hasProfile = true; return wait(state.business.id); },
    async joinBusiness() { state.role = 'employee'; state.hasProfile = true; return wait(state.business.id); },
  },
  team: {
    listMembers: () => wait(clone(state.members)),
    getJoinCode: () => { owner(); return wait(state.joinCode); },
    rotateJoinCode: () => { owner(); state.joinCode = Math.random().toString(16).slice(2, 12).toUpperCase().padEnd(10, '0'); return wait(state.joinCode); },
    removeMember: (id) => { owner(); state.members = state.members.filter((m) => m.id !== id); return wait(true); },
  },
  products: {
    list: () => wait(clone(P)),
    get: (id) => wait(clone(P.find((p) => p.id === id) || null)),
    findByCode: (v) => { const c = String(v || '').trim().toUpperCase(); return wait(clone(P.find((p) => p.code === c || p.barcode === c) || null)); },
    async create(f) { owner(); const p = { id: 'p' + seq, imageUrl: f.imagePath || '', code: 'FS-' + hex(), barcode: '', batch: '', mfgDate: '', brand: '', category: '', recallStatus: 'none', recallReason: '', recallDate: '', updatedAt: now(), ...f, quantity: Number(f.quantity) || 0, lowStockThreshold: Number(f.lowStockThreshold) || 0 }; P.unshift(p); return wait(clone(p)); },
    async update(id, f) { owner(); const p = P.find((x) => x.id === id); Object.assign(p, f, { imageUrl: f.imagePath || '', quantity: Number(f.quantity ?? p.quantity), lowStockThreshold: Number(f.lowStockThreshold ?? p.lowStockThreshold), updatedAt: now() }); return wait(clone(p)); },
    async remove(id) { owner(); const i = P.findIndex((x) => x.id === id); if (i >= 0) P.splice(i, 1); return wait(true); },
    async adjustStock(id, delta) { const p = P.find((x) => x.id === id); const b = p.quantity; need(b + delta >= 0, 'Stock cannot go below zero.'); p.quantity = b + delta; lowCheck(p, b); return wait(p.quantity); },
    seedSamples: () => wait(0),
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
    async markRead(ids) { state.notifs.forEach((n) => { if (ids.includes(n.id)) n.read_at = now(); }); return wait(ids.length); },
  },
  prefs: { get: () => wait({ ...state.prefs }), async save(p) { state.prefs = { ...p }; } },
  push: {
    saveSubscription: () => wait(true), deleteSubscription: () => wait(true), listMine: () => wait([]),
    sendTest: () => wait({ inbox: true, subscriptions: 0, pushed: 0, failed: 0, removed: 0 }),
  },
};
export default api;
