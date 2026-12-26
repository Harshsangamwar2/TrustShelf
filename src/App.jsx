import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import api, { configured } from './data/api.js';
import { pushState, enablePush, disablePush, currentSubscription, isIOS, loadPushConfig } from './push.js';

/* ───────── helpers ───────── */
const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
const todayStr = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const daysLeft = (iso) => Math.round((new Date(iso + 'T00:00:00Z') - new Date(todayStr() + 'T00:00:00Z')) / 86400000);
const fmtDate = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtWhen = (ts) => new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
function expiryInfo(p) {
  const d = daysLeft(p.expiryDate);
  if (d < 0) return { key: 'expired', label: 'Expired', text: `Expired ${-d} day${d === -1 ? '' : 's'} ago`, d };
  if (d === 0) return { key: 'today', label: 'Expires today', text: 'Expires today', d };
  if (d <= 2) return { key: 'soon', label: `${d} day${d === 1 ? '' : 's'} left`, text: `${d} day${d === 1 ? '' : 's'} left`, d };
  return { key: 'fresh', label: 'Fresh', text: `${d} days left`, d };
}
const isLow = (p) => p.lowStockThreshold > 0 && p.quantity < p.lowStockThreshold;
const rowKey = (p) => { const e = expiryInfo(p).key; return e !== 'fresh' ? e : isLow(p) ? 'low' : 'fresh'; };

const Icon = ({ n }) => {
  const P = {
    box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9Zm0 0 9 4.5m0 0 9-4.5M12 12v9',
    scan: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 12h10',
    bell: 'M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9ZM10 18a2 2 0 0 0 4 0',
    home: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm10 3-4.3-4.3',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-14v5l3 2',
    warn: 'M12 4 2.5 20h19zM12 10v4m0 3v.01',
    down: 'M3 7l6 6 4-4 8 8M21 11v6h-6',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>;
};
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
function Count({ to }) {
  const [v, setV] = useState(0);
  useEffect(() => { const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; if (reduce) { setV(to); return undefined; } let raf; const t0 = performance.now(); const from = 0; const step = (t) => { const k = Math.min(1, (t - t0) / 700); setV(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf); }, [to]);
  return <>{v}</>;
}
const Status = ({ p }) => { const e = expiryInfo(p); return <span className={`chip ${e.key}`}>{e.label}</span>; };

function Field({ label, hint, children }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
function Empty({ title, children, action }) { return <div className="empty"><h2>{title}</h2><p className="muted">{children}</p>{action}</div>; }

function Pic({ p, alt = '', ...rest }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [p.imageUrl]);
  const src = p.imageUrl && !bad ? p.imageUrl : p.artUrl;
  return src ? <img src={src} alt={alt} loading="lazy" onError={() => setBad(true)} {...rest} /> : <span className="ph-letter">{(p.name || '?').charAt(0).toUpperCase()}</span>;
}
function Thumb({ p, size = 52 }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [p.imageUrl]);
  return <span className="thumb" style={{ width: size, height: size }} aria-hidden="true"><Pic p={p} /></span>;
}

/* ───────── router ───────── */
function useRouter() {
  const [path, setPath] = useState(import.meta.env.VITE_DEMO ? '/' : window.location.pathname);
  useEffect(() => { if (import.meta.env.VITE_DEMO) return undefined; const f = () => setPath(window.location.pathname); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, []);
  const navigate = useCallback((to, replace) => {
    if (import.meta.env.VITE_DEMO) { setPath(to); window.scrollTo(0, 0); return; } // preview build: in-memory routing, no history API
    if (to === window.location.pathname) return; window.history[replace ? 'replaceState' : 'pushState']({}, '', to); setPath(to); window.scrollTo(0, 0);
  }, []);
  return { path, navigate };
}
function Link({ to, children, className, ...r }) { const { navigate } = useApp(); return <a href={to} className={className} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); navigate(to); }} {...r}>{children}</a>; }

/* ───────── root ───────── */
export default function App() {
  const { path, navigate } = useRouter();
  const [session, setSession] = useState(undefined);
  const [me, setMe] = useState({ user: null, profile: null, business: null });
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState(null);
  const [theme, setThemeState] = useState(() => { try { return localStorage.getItem('ts_theme') || 'system'; } catch { return 'system'; } });
  const [unread, setUnread] = useState(0);
  const [startErr, setStartErr] = useState(null);
  const [mode, setModeState] = useState(() => { try { return localStorage.getItem('ts_mode') === 'employee' ? 'employee' : 'owner'; } catch { return 'owner'; } });
  const setMode = useCallback((m) => { setModeState(m); try { localStorage.setItem('ts_mode', m); } catch { /* ignore */ } }, []);

  const toast = useCallback((message, kind) => { setToastMsg({ message, kind }); clearTimeout(window.__t); window.__t = setTimeout(() => setToastMsg(null), 3500); }, []);
  const setTheme = (t) => { setThemeState(t); try { localStorage.setItem('ts_theme', t); } catch {} if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; };

  const refreshMe = useCallback(async () => { try { setMe(await api.me.get()); } catch (e) { toast(e.message, 'err'); } }, [toast]);
  useEffect(() => { if (!configured) { setSession(null); setLoading(false); return; } let off = () => {}; (async () => { await loadPushConfig(); let s = await api.auth.getSession(); if (!s && api.auth.autoStart) { try { s = await api.auth.autoStart(); } catch (e) { setStartErr(e.message || 'Could not start the app.'); } } setSession(s); off = api.auth.onAuthChange((x) => setSession(x)); })(); return () => off(); }, []);
  useEffect(() => { if (session === undefined) return; if (!session) { setMe({ user: null, profile: null, business: null }); setLoading(false); return; } setLoading(true); refreshMe().finally(() => setLoading(false)); }, [session, refreshMe]);

  const refreshUnread = useCallback(async () => { try { setUnread(await api.notifications.unreadCount()); } catch {} }, []);
  useEffect(() => { if (!me.profile) return; refreshUnread(); const t = setInterval(refreshUnread, 60000); const f = () => document.visibilityState === 'visible' && refreshUnread(); document.addEventListener('visibilitychange', f); return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); }; }, [me.profile, refreshUnread]);

  const switchMode = useCallback(async (m) => { try { if (m === 'owner' && me.profile?.role !== 'owner') { await api.me.claimOwner(); await refreshMe(); } setMode(m); toast(m === 'owner' ? 'Owner mode on' : 'Employee mode on'); } catch (e) { toast(e.message, 'err'); } }, [me.profile, refreshMe, setMode, toast]);
  const ctx = useMemo(() => ({ api, switchMode, user: me.user, profile: me.profile, business: me.business, role: me.profile?.role, isOwner: me.profile?.role === 'owner' && mode === 'owner', canEdit: (me.profile?.role === 'owner' && mode === 'owner') || !!me.profile?.canEditProducts, canStock: me.profile?.role === 'owner' || me.profile?.canAdjustStock !== false, realOwner: me.profile?.role === 'owner', mode, setMode, refreshMe, toast, navigate, theme, setTheme, unread, refreshUnread }), [me, mode, setMode, switchMode, refreshMe, toast, navigate, theme, unread, refreshUnread]);

  let body;
  if (loading || session === undefined) body = <AuthFrame tag="Loading your shop…"><div className="skel" style={{ aspectRatio: '3 / 1' }} /></AuthFrame>;
  else if (!session) body = <AuthFrame tag="Could not start."><h1>No connection</h1><p className="muted">{startErr || 'Check your internet and try again.'}</p><button className="btn primary block" onClick={() => window.location.reload()}>Try again</button></AuthFrame>;
  else if (!me.profile) body = <Onboarding />;
  else body = <Shell path={path} />;

  return <Ctx.Provider value={ctx}>{body}{toastMsg && <div className={`toast ${toastMsg.kind || ''}`} role="status" aria-live="polite">{toastMsg.message}</div>}</Ctx.Provider>;
}

/* ───────── auth + onboarding ───────── */
const BrandMark = ({ cls = 'brand-mark' }) => <svg className={cls} viewBox="0 0 400 300" aria-hidden="true"><defs><linearGradient id="bgy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFE27A" /><stop offset="1" stopColor="#F5B82E" /></linearGradient><linearGradient id="bgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#17A733" /><stop offset="1" stopColor="#0A6B1A" /></linearGradient></defs>
  <rect x="38" y="132" width="96" height="100" rx="16" fill="url(#bgg)" /><rect x="32" y="116" width="108" height="26" rx="12" fill="#0B3D14" /><rect x="58" y="164" width="56" height="34" rx="8" fill="#fff" opacity=".92" />
  <rect x="152" y="96" width="62" height="136" rx="18" fill="url(#bgy)" /><rect x="165" y="68" width="36" height="34" rx="8" fill="#0B3D14" /><rect x="164" y="140" width="38" height="46" rx="8" fill="#fff" opacity=".9" />
  <rect x="234" y="124" width="108" height="108" rx="22" fill="#fff" stroke="#0C831F" strokeWidth="10" /><rect x="228" y="106" width="120" height="30" rx="13" fill="url(#bgy)" /><rect x="256" y="160" width="64" height="38" rx="8" fill="#0C831F" />
  <rect x="14" y="230" width="372" height="30" rx="15" fill="#0B3D14" /><rect x="44" y="270" width="312" height="12" rx="6" fill="#0B3D14" opacity=".18" />
  <circle cx="338" cy="58" r="44" fill="url(#bgy)" stroke="#0B3D14" strokeWidth="10" /><path d="M316 60l17 17 31-36" fill="none" stroke="#0B3D14" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" /></svg>;
function Brand() { return <div className="stack"><div className="word">Trust<b>Shelf</b></div><BrandMark cls="" /></div>; }
function AuthFrame({ children, tag }) { return <div className="authwrap"><div className="authtop"><Brand /><p>{tag}</p></div><div className="auth">{children}</div></div>; }
function Auth() {
  const { toast } = useApp();
  const [mode, setMode] = useState('signin'); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setBusy(true); try { if (mode === 'signup') await api.auth.signUp(email.trim(), pw); else await api.auth.signIn(email.trim(), pw); } catch (er) { toast(er.message, 'err'); } finally { setBusy(false); } };
  return <AuthFrame tag="Know what is on your shelf. Sell it before it expires."><h1>{mode === 'signin' ? 'Sign in' : 'Create your account'}</h1>
    <p className="muted">{mode === 'signin' ? 'Pick up where your shop left off.' : 'Own a shop or work at one — you will choose next.'}</p>
    {!configured && <div className="banner err" role="alert"><div className="grow"><b>Not connected to a backend.</b><div className="small">This build is missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.</div></div></div>}
    <form onSubmit={submit} style={{ marginTop: 20 }}>
      <Field label="Email"><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Password" hint={mode === 'signup' ? 'At least 6 characters.' : null}><input className="input" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <button className="btn primary block" disabled={busy || !configured}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}</button>
    </form>
    <p style={{ textAlign: 'center', marginTop: 16 }}><button className="btn ghost" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>{mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}</button></p>
  </AuthFrame>;
}
function Onboarding() {
  const { toast, refreshMe } = useApp();
  const [kind, setKind] = useState('owner'); const [biz, setBiz] = useState(''); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); try {
    if (kind === 'owner') await api.me.createBusiness({ businessName: biz.trim(), displayName: 'Owner', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata' });
    if (kind === 'owner' && !import.meta.env.VITE_DEMO) { try { const { SAMPLES } = await import('./data/samples.js'); await api.products.seedSamples(SAMPLES); } catch { /* the shop still works; products can be added by hand */ } }
    else await api.me.joinBusiness({ joinCode: code.trim(), displayName: 'Staff' });
    await refreshMe();
  } catch (er) { toast(er.message, 'err'); } finally { setBusy(false); } };
  return <AuthFrame tag="Welcome. Let us set up your shelf."><h1>{kind === 'owner' ? 'Name your shop' : 'Join a shop'}</h1>
    <form onSubmit={go} style={{ marginTop: 16 }}>
      {kind === 'owner'
        ? <Field label="Shop name" hint="You can start adding products right after this."><input className="input" required minLength={2} maxLength={80} value={biz} onChange={(e) => setBiz(e.target.value)} placeholder="Sharma General Store" /></Field>
        : <Field label="Join code" hint="Ask the shop owner. It is in their Settings, under Team."><input className="input code" required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" /></Field>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Please wait…' : kind === 'owner' ? 'Start' : 'Join shop'}</button>
    </form>
    <p style={{ textAlign: 'center', marginTop: 16 }}><button type="button" className="btn ghost" onClick={() => setKind(kind === 'owner' ? 'employee' : 'owner')}>{kind === 'owner' ? 'Have a join code from a shop? Join it' : 'Start my own shop instead'}</button></p>
  </AuthFrame>;
}

/* ───────── shell ───────── */
const ROTATE = ['Amul butter', 'Maggi masala', 'Tata salt', 'Parle-G', 'Dettol soap', 'a QR code or barcode'];
function Shell({ path }) {
  const { unread, business, isOwner, switchMode } = useApp();
  const [q, setQ] = useState(''); const [ph, setPh] = useState(0);
  useEffect(() => { const t = setInterval(() => setPh((x) => (x + 1) % ROTATE.length), 2400); return () => clearInterval(t); }, []);
  const tabs = [['/', 'Inventory', 'home'], ['/scan', 'Scan', 'scan', true], ['/alerts', 'Alerts', 'bell'], ['/settings', 'Settings', 'gear']];
  const active = (to) => (to === '/' ? path === '/' || path.startsWith('/product') : path.startsWith(to));
  return <div className="app">
    <header className="top">
      <div className="top-in">
        <Link to="/" className="brand"><BrandMark /><span>Trust<b>Shelf</b></span></Link>
        <nav className="toplinks" aria-label="Main">{tabs.map(([to, label, icon]) => <Link key={to} to={to} aria-current={active(to) ? 'page' : undefined}><Icon n={icon} />{label}{to === '/alerts' && unread > 0 && <span className="chip expired">{unread}</span>}</Link>)}</nav>
        <span className="spacer" />
        <span className="shoppill"><b>{business?.name}</b><span>{isOwner ? 'Owner' : 'Employee'}</span></span>
        <div className="modesw" role="group" aria-label="Switch mode"><button aria-pressed={isOwner} onClick={() => switchMode('owner')}>Owner</button><button aria-pressed={!isOwner} onClick={() => switchMode('employee')}>Employee</button></div>
        <Link to="/alerts" className="iconbtn bell" aria-label={`Alerts${unread ? `, ${unread} unread` : ''}`}><Icon n="bell" />{unread > 0 && <span className="badge-dot">{unread > 99 ? '99+' : unread}</span>}</Link>
      </div>
      {path === '/' && <div className="top-search"><label className="searchbox"><Icon n="search" />
        {!q && <span className="ph" key={ph}>Search “{ROTATE[ph]}”</span>}
        <input type="search" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button type="button" className="clear" aria-label="Clear search" onClick={() => setQ('')}>×</button>}</label></div>}
    </header>
    <main className="main"><div className="page" key={path}><Route path={path} q={q} setQ={setQ} /></div></main>
    <nav className="tabbar" aria-label="Main">
      {tabs.map(([to, label, icon, big]) => <Link key={to} to={to} className={big ? 'scan-tab' : ''} aria-current={active(to) ? 'page' : undefined}>
        {big ? <span className="ring"><Icon n={icon} /></span> : <span className="ico"><Icon n={icon} /></span>}{label}
        {to === '/alerts' && unread > 0 && <span className="badge-dot" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
      </Link>)}
    </nav>
  </div>;
}
function Route({ path, q, setQ }) {
  if (path === '/') return <Inventory q={q} setQ={setQ} />;
  if (path === '/product/new') return <ProductForm />;
  let m = path.match(/^\/product\/([^/]+)\/edit$/); if (m) return <ProductForm id={m[1]} />;
  m = path.match(/^\/product\/([^/]+)$/); if (m) return <ProductDetail id={m[1]} />;
  if (path === '/scan') return <Scan />;
  if (path === '/alerts') return <Alerts />;
  if (path === '/team') return <Team />;
  if (path === '/settings') return <Settings />;
  if (path === '/settings/notifications') return <NotificationSettings />;
  if (path === '/import') return <ImportLocal />;
  return <Empty title="Page not found" action={<Link className="btn primary" to="/">Back to inventory</Link>}>That page does not exist.</Empty>;
}
function useLoad(fn, deps) {
  const [state, set] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(async () => { try { set((s) => ({ ...s, loading: true })); set({ loading: false, data: await fn(), error: null }); } catch (e) { set({ loading: false, data: null, error: e.message }); } }, deps); // eslint-disable-line
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
const Err = ({ msg, retry }) => <div className="banner err" role="alert"><div className="grow">{msg}</div>{retry && <button className="btn sm" onClick={retry}>Retry</button>}</div>;

/* ───────── inventory ───────── */
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
function Inventory({ q = '', setQ = () => {} }) {
  const { isOwner, canEdit, canStock, profile, toast, navigate } = useApp();
  const { loading, data, error, reload } = useLoad(() => api.products.list(), []);
  const [filter, setFilter] = useState('all'); const [cat, setCat] = useState('all'); const [sort, setSort] = useState('expiry');
  const [over, setOver] = useState({}); const [popId, setPopId] = useState(null);
  const list = useMemo(() => (data || []).map((p) => (over[p.id] != null ? { ...p, quantity: over[p.id] } : p)), [data, over]);
  const counts = useMemo(() => ({ all: list.length, expired: list.filter((p) => expiryInfo(p).key === 'expired').length, soon: list.filter((p) => ['today', 'soon'].includes(expiryInfo(p).key)).length, low: list.filter(isLow).length, value: list.reduce((a, p) => a + (Number(p.price) || 0) * p.quantity, 0), units: list.reduce((a, p) => a + p.quantity, 0) }), [list]);
  const cats = useMemo(() => { const m = new Map(); list.forEach((p) => { const c = p.category || 'Other'; if (!m.has(c)) m.set(c, { name: c, n: 0, img: '' }); const o = m.get(c); o.n += 1; if (!o.img && (p.imageUrl || p.artUrl)) o.img = p.imageUrl || p.artUrl; }); return [...m.values()]; }, [list]);
  const shown = list.filter((p) => {
    const e = expiryInfo(p).key;
    if (filter === 'expired' && e !== 'expired') return false; if (filter === 'soon' && !['today', 'soon'].includes(e)) return false; if (filter === 'low' && !isLow(p)) return false;
    if (cat !== 'all' && (p.category || 'Other') !== cat) return false;
    const s = q.trim().toLowerCase(); return !s || [p.name, p.brand, p.category, p.barcode, p.code, p.batch].some((v) => (v || '').toLowerCase().includes(s));
  }).sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'stock' ? a.quantity - b.quantity : daysLeft(a.expiryDate) - daysLeft(b.expiryDate)));
  const selectStat = (k) => { setCat('all'); setQ(''); setFilter(filter === k ? 'all' : k); };
  const clearAll = () => { setFilter('all'); setCat('all'); setQ(''); };
  const adj = async (p, d) => {
    if (!canStock) return toast('You do not have permission to change stock.', 'err');
    if (p.quantity + d < 0) return; const prev = p.quantity; setOver((o) => ({ ...o, [p.id]: prev + d })); setPopId(p.id + ':' + (prev + d));
    try { const v = await api.products.adjustStock(p.id, d); setOver((o) => ({ ...o, [p.id]: v })); } catch (er) { setOver((o) => ({ ...o, [p.id]: prev })); toast(er.message, 'err'); }
  };
  const attention = counts.expired + counts.soon + counts.low;
  const first = (profile?.displayName || '').split(' ')[0];
  const heroImgs = list.filter((p) => p.imageUrl || p.artUrl).slice(0, 3);
  const statDefs = [['all', 'Products', 'box'], ['expired', 'Expired', 'warn'], ['soon', 'Expiring soon', 'clock'], ['low', 'Low stock', 'down']];
  const title = filter === 'all' ? (cat === 'all' ? 'All products' : cat) : statDefs.find((x) => x[0] === filter)[1];
  return <>
    {isOwner ? <>
    <section className="hero" aria-label="Summary">
      <div className="hero-copy"><div className="hello">{greeting()}{first ? `, ${first}` : ''}</div>
        <h1>{attention > 0 ? `${attention} item${attention === 1 ? '' : 's'} need attention` : 'Your shelves look good'}</h1>
        <p>{attention > 0 ? 'Expired, expiring or running low. Sort them before customers notice.' : 'Nothing is expiring or running low right now.'} Checked at 8 AM, 2 PM and 8 PM.</p>
        <div className="hero-nums"><span><b>{inr(counts.value)}</b>stock value</span><span><b>{counts.units.toLocaleString('en-IN')}</b>units</span><span><b>{counts.all}</b>products</span></div>
        <button className="btn yellow" onClick={() => navigate('/alerts')}>Review alerts</button></div>
      {heroImgs.length > 0 && <div className="hero-art" aria-hidden="true">{heroImgs.map((p) => <Pic key={p.id} p={p} />)}</div>}
    </section>
    {error && <Err msg={error} retry={reload} />}
    <div className="stats" role="group" aria-label="Filter by status">
      {statDefs.map(([k, l, ic], i) => <button key={k} className={`stat ${k === 'soon' ? 'soon' : k}`} style={{ '--i': i }} aria-pressed={filter === k} onClick={() => selectStat(k)}>
        <span className="bub"><Icon n={ic} /></span><span><b className="num"><Count to={counts[k]} /></b><span className="lbl">{l}</span></span></button>)}
    </div>
    </> : <div className="chips" role="group" aria-label="Filter by status">{statDefs.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => selectStat(k)}>{l} <b className="num">{counts[k]}</b></button>)}</div>}
    {cats.length > 1 && <><div className="sec-head"><h2>Categories</h2></div>
      <div className="cats" role="group" aria-label="Category">
        <button className="cat" style={{ '--i': 0 }} aria-pressed={cat === 'all'} onClick={() => setCat('all')}><span className="tile mono"><BrandMark cls="" /></span>All</button>
        {cats.map((c, i) => <button key={c.name} className="cat" style={{ '--i': i + 1 }} aria-pressed={cat === c.name} onClick={() => setCat(cat === c.name ? 'all' : c.name)}>
          <span className="tile mono">{c.img ? <img src={c.img} alt="" loading="lazy" /> : c.name.charAt(0)}</span>{c.name}</button>)}
      </div></>}
    <div className="sec-head"><h2>{title} <span className="muted small num">({shown.length})</span></h2>
      {canEdit && <Link className="btn primary sm addbtn" to="/product/new">+ Add product</Link>}
      <select className="sort" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}><option value="expiry">Expiry: soonest</option><option value="stock">Stock: lowest</option><option value="name">Name: A to Z</option></select></div>
    {loading && !data ? <div className="grid">{Array.from({ length: 10 }, (_, i) => <div key={i} className="skel" />)}</div>
      : list.length === 0 && !error ? <Empty title="No products yet" action={canEdit ? <><Link className="btn primary" to="/product/new">Add your first product</Link> <Link className="btn" to="/import">Import from the old app</Link></> : null}>{isOwner ? 'Add products so you and your team can track expiry and stock.' : 'Your shop owner has not added any products yet.'}</Empty>
      : shown.length === 0 ? <Empty title="Nothing matches" action={(filter !== 'all' || cat !== 'all' || q) ? <button className="btn primary" onClick={clearAll}>Clear filters</button> : null}>{[filter !== 'all' && statDefs.find((x) => x[0] === filter)[1], cat !== 'all' && cat, q && `“${q}”`].filter(Boolean).join(' + ') || 'Try a different search.'} has no products.</Empty>
      : <div className="grid">{shown.map((p, i) => { const e = expiryInfo(p); const low = isLow(p); const out = p.quantity === 0; const pct = Math.min(100, Math.round((p.quantity / Math.max(1, (p.lowStockThreshold || 5) * 3)) * 100));
          return <article key={p.id} className={`pcard k-${e.key}`} style={{ '--i': i }}>
            <Link to={`/product/${p.id}`} className="pimg" aria-label={p.name}><Pic p={p} />
              {e.key !== 'fresh' && <span className={`pbadge ${e.key}`}>{e.label}</span>}{p.recallStatus === 'recall' && <span className="recall">Recall</span>}</Link>
            <Link to={`/product/${p.id}`} className="pname">{p.name}</Link>
            <div className="pmeta">{[p.brand, p.category].filter(Boolean).join(' · ')}</div>
            {p.price !== '' && p.price != null && <div className="pprice num">{inr(p.price)}</div>}
            <div className={`pexp ${e.key}`}><i />{e.text}</div>
            <div className={`pbar ${out ? 'out' : low ? 'low' : ''}`} aria-hidden="true"><i style={{ width: `${out ? 4 : Math.max(6, pct)}%` }} /></div>
            <div className="pfoot"><div className={`stock ${out ? 'out' : low ? 'low' : ''}`}><b>{out ? 'Out' : p.unit}</b>{out ? 'of stock' : 'in stock'}</div>
              <div className="mini" role="group" aria-label={`Adjust stock for ${p.name}`}><button aria-label="Remove one" disabled={out || !canStock} onClick={() => adj(p, -1)}>−</button><output className={`num ${popId === p.id + ':' + p.quantity ? 'pop' : ''}`} key={p.quantity}>{p.quantity}</output><button aria-label="Add one" disabled={!canStock} onClick={() => adj(p, 1)}>+</button></div></div>
          </article>; })}</div>}
  </>;
}

/* ───────── product ───────── */
function QR({ value }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) QRCode.toCanvas(ref.current, value, { width: 200, margin: 0, color: { dark: '#15171A', light: '#FFFFFF' } }).catch(() => {}); }, [value]);
  return <div className="qrbox"><canvas ref={ref} aria-label={`QR code for ${value}`} /></div>;
}
function ProductDetail({ id }) {
  const { isOwner, canEdit, canStock, toast, navigate, refreshUnread } = useApp();
  const { loading, data: p, error, reload } = useLoad(() => api.products.get(id), [id]);
  const [qty, setQty] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (p) setQty(p.quantity); }, [p]);
  if (loading && !p) return <p className="muted">Loading…</p>;
  if (error) return <Err msg={error} retry={reload} />;
  if (!p) return <Empty title="Product not found" action={<Link className="btn primary" to="/">Back to inventory</Link>}>It may have been removed.</Empty>;
  const e = expiryInfo(p);
  const adjust = async (d) => { if (!canStock) return toast('You do not have permission to change stock.', 'err'); if (busy || qty + d < 0) return; setBusy(true); const prev = qty; setQty(qty + d); try { setQty(await api.products.adjustStock(p.id, d)); } catch (er) { setQty(prev); toast(er.message, 'err'); } finally { setBusy(false); } };
  const del = async () => { if (!window.confirm(`Delete "${p.name}"? This cannot be undone.`)) return; try { await api.products.remove(p.id); toast('Product deleted'); navigate('/', true); } catch (er) { toast(er.message, 'err'); } };
  const download = () => { QRCode.toDataURL(p.code, { width: 600, margin: 2 }).then((u) => { const a = document.createElement('a'); a.href = u; a.download = `${p.code}.png`; a.click(); }); };
  return <>
    <Link to="/" className="crumb">← Inventory</Link>
    <div className="pd"><div className="pd-img"><div className="hero-img"><Pic p={p} alt={p.name} /></div></div><div className="pd-info">
    <div className="page-head"><div style={{ minWidth: 0 }}><h1>{p.name}</h1><div className="muted">{[p.brand, p.category].filter(Boolean).join(' · ')}</div></div></div>
    {p.recallStatus === 'recall' && <div className="banner err" role="alert"><div className="grow"><b>Recalled product.</b> Do not sell.<div className="small">{p.recallReason || 'No reason recorded.'}{p.recallDate ? ` Recall date: ${fmtDate(p.recallDate)}.` : ''}</div></div></div>}
    <div className="panel">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}><Status p={p} />{isLow(p) && <span className="chip low">{p.quantity === 0 ? 'Out of stock' : 'Low stock'}</span>}<span className="muted small">{e.text}</span></div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div><div className="small muted">In stock</div><div className="muted xs">Alert below {p.lowStockThreshold} {p.unit}</div></div>
        <div className="stepper"><button aria-label="Remove one" onClick={() => adjust(-1)} disabled={busy || qty === 0 || !canStock}>−</button><output aria-live="polite" key={qty} className="num pop">{qty ?? p.quantity}</output><button aria-label="Add one" onClick={() => adjust(1)} disabled={busy}>+</button></div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>{[-10, -5, 5, 10].map((d) => <button key={d} className="btn sm" onClick={() => adjust(d)} disabled={busy || qty + d < 0}>{d > 0 ? `+${d}` : d}</button>)}</div>
    </div>
    <div className="panel"><dl className="kv">
      {p.price !== '' && p.price != null && <><dt>Price</dt><dd className="num">{inr(p.price)}</dd></>}{isOwner && p.price !== '' && p.price != null && <><dt>Stock value</dt><dd className="num">{inr(p.price * (qty ?? p.quantity))}</dd></>}
      <dt>Expiry date</dt><dd className="num">{fmtDate(p.expiryDate)}</dd><dt>Made on</dt><dd className="num">{fmtDate(p.mfgDate)}</dd>
      <dt>Batch</dt><dd>{p.batch || '—'}</dd><dt>Barcode</dt><dd className="code">{p.barcode || '—'}</dd><dt>TrustShelf code</dt><dd className="code">{p.code}</dd>
    </dl></div>
    {isOwner && <div className="panel"><h3 style={{ marginBottom: 10 }}>QR label</h3><QR value={p.code} /><p className="small muted">Contains only the code {p.code}. Stick it on the shelf or pack; scanning it opens this product.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn" onClick={download}>Download PNG</button><button className="btn" onClick={() => window.print()}>Print</button></div></div>}
    {canEdit && <div style={{ display: 'flex', gap: 8 }}><Link className="btn" to={`/product/${p.id}/edit`}>Edit product</Link><button className="btn danger" onClick={del}>Delete</button></div>}
    </div></div>
  </>;
}
function PhotoField({ f, setF }) {
  const { toast, business } = useApp();
  const [busy, setBusy] = useState(false);
  const inp = useRef(null);
  const pick = async (e) => {
    const file = e.target.files && e.target.files[0]; e.target.value = ''; if (!file) return;
    setBusy(true);
    try { const r = await api.products.uploadImage(file, business.id); setF((x) => ({ ...x, imagePath: r.path, imageUrl: r.url })); }
    catch (er) { toast(er.message, 'err'); } finally { setBusy(false); }
  };
  return <div className="panel photo-field">
    <Thumb p={{ name: f.name, imageUrl: f.imageUrl }} size={88} />
    <div className="grow"><b>Product photo</b><div className="small muted">Shows in the inventory list. A clear photo of the pack helps staff find it fast.</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn sm" disabled={busy} onClick={() => inp.current && inp.current.click()}>{busy ? 'Uploading…' : f.imageUrl ? 'Change photo' : 'Take or choose photo'}</button>
        {f.imageUrl && !busy && <button type="button" className="btn sm" onClick={() => setF((x) => ({ ...x, imagePath: '', imageUrl: '' }))}>Remove</button>}
      </div>
      <input ref={inp} id="product-photo" type="file" accept="image/*" hidden onChange={pick} /></div>
  </div>;
}
function ProductForm({ id }) {
  const { toast, navigate, canEdit: isOwner } = useApp();
  const blank = { name: '', brand: '', category: '', barcode: '', batch: '', mfgDate: '', expiryDate: '', quantity: 0, lowStockThreshold: 10, unit: 'units', price: '', recallStatus: 'none', recallReason: '', recallDate: '' };
  const [f, setF] = useState(blank); const [busy, setBusy] = useState(false); const [ready, setReady] = useState(!id);
  useEffect(() => { if (id) api.products.get(id).then((p) => { if (p) setF(p); setReady(true); }).catch((e) => toast(e.message, 'err')); }, [id, toast]);
  if (!isOwner) return <Empty title="Owners only" action={<Link className="btn" to="/">Back to inventory</Link>}>You need permission from the shop owner to add or edit products.</Empty>;
  if (!ready) return <p className="muted">Loading…</p>;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => { e.preventDefault();
    if (f.mfgDate && f.mfgDate > f.expiryDate) return toast('Expiry date must be after the made-on date.', 'err');
    setBusy(true); try { const saved = id ? await api.products.update(id, f) : await api.products.create(f); toast(id ? 'Saved' : 'Product added'); navigate(`/product/${saved.id}`, true); } catch (er) { toast(er.message, 'err'); } finally { setBusy(false); } };
  return <><div className="page-head"><h1>{id ? 'Edit product' : 'Add product'}</h1></div>
    <form onSubmit={submit}>
      <PhotoField f={f} setF={setF} />
      <Field label="Product name"><input className="input" required maxLength={120} value={f.name} onChange={set('name')} /></Field>
      <div className="row2"><Field label="Brand"><input className="input" maxLength={80} value={f.brand} onChange={set('brand')} /></Field><Field label="Category"><input className="input" maxLength={60} value={f.category} onChange={set('category')} /></Field></div>
      <div className="row2"><Field label="Barcode" hint="Printed on the pack, if any."><input className="input code" inputMode="numeric" maxLength={32} value={f.barcode} onChange={set('barcode')} /></Field><Field label="Batch / lot"><input className="input" maxLength={40} value={f.batch} onChange={set('batch')} /></Field></div>
      <div className="row2"><Field label="Made on"><input className="input" type="date" value={f.mfgDate} onChange={set('mfgDate')} /></Field><Field label="Expiry date"><input className="input" type="date" required value={f.expiryDate} onChange={set('expiryDate')} /></Field></div>
      <div className="row2"><Field label="Quantity in stock"><input className="input num" type="number" min="0" required value={f.quantity} onChange={set('quantity')} /></Field><Field label="Low-stock alert below" hint="Set 0 to turn off."><input className="input num" type="number" min="0" value={f.lowStockThreshold} onChange={set('lowStockThreshold')} /></Field></div>
      <div className="row2"><Field label="Unit"><input className="input" maxLength={20} value={f.unit} onChange={set('unit')} /></Field><Field label="Price (₹)"><input className="input num" type="number" min="0" step="0.01" value={f.price ?? ''} onChange={set('price')} /></Field></div>
      <div className="panel"><label className="sw" style={{ padding: 0, border: 0 }}><span><b>Recalled product</b><div className="small muted">Shows a warning to everyone on your team.</div></span><input type="checkbox" checked={f.recallStatus === 'recall'} onChange={(e) => setF({ ...f, recallStatus: e.target.checked ? 'recall' : 'none' })} /></label>
        {f.recallStatus === 'recall' && <div style={{ marginTop: 12 }}><Field label="Reason"><textarea className="input" rows={2} maxLength={500} value={f.recallReason} onChange={set('recallReason')} /></Field><Field label="Recall date"><input className="input" type="date" value={f.recallDate} onChange={set('recallDate')} /></Field></div>}</div>
      <div style={{ display: 'flex', gap: 8 }}><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button><button type="button" className="btn" onClick={() => (import.meta.env.VITE_DEMO ? navigate(id ? '/product/' + id : '/') : window.history.back())}>Cancel</button></div>
    </form></>;
}

/* ───────── scan ───────── */
function Scan() {
  const { navigate, toast } = useApp();
  const [err, setErr] = useState(null); const [manual, setManual] = useState(''); const [miss, setMiss] = useState(null); const [starting, setStarting] = useState(true); const [matches, setMatches] = useState([]);
  const scanner = useRef(null); const busy = useRef(false);
  const resolve = useCallback(async (raw, method) => {
    if (busy.current) return; busy.current = true;
    try { const p = await api.products.findByCode(raw); await api.scans.record({ code: String(raw).slice(0, 64), productId: p?.id, found: !!p, method }).catch(() => {}); if (p) navigate(`/product/${p.id}`); else { let m = []; if (method === 'manual') { try { m = await api.products.search(raw); } catch { /* ignore */ } } if (m.length === 1) navigate(`/product/${m[0].id}`); else if (m.length) { setMiss(null); setMatches(m); busy.current = false; } else { setMatches([]); setMiss(raw); busy.current = false; } } }
    catch (e) { toast(e.message, 'err'); busy.current = false; }
  }, [navigate, toast]);
  const stop = useCallback(async () => { const s = scanner.current; scanner.current = null; if (s) { try { await s.stop(); } catch {} try { s.clear(); } catch {} } }, []);
  const start = useCallback(async () => {
    setErr(null); setMiss(null); setStarting(true); busy.current = false;
    if (!navigator.mediaDevices?.getUserMedia) { setErr('This browser cannot open the camera. Type the code below instead.'); setStarting(false); return; }
    try { const s = new Html5Qrcode('reader'); scanner.current = s; await s.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 200 } }, (t) => resolve(t, 'camera'), () => {}); }
    catch (e) { const m = String(e); setErr(/NotAllowed|Permission/i.test(m) ? 'Camera access is blocked. Allow the camera for this site in your browser settings, then tap Try again. You can also type the code below.' : /NotFound|Overconstrained/i.test(m) ? 'No camera was found on this device. Type the code below instead.' : 'The camera could not start. Close other apps using it and tap Try again, or type the code below.'); }
    finally { setStarting(false); }
  }, [resolve]);
  useEffect(() => { start(); return () => { stop(); }; }, [start, stop]);
  return <><div className="page-head"><h1>Scan</h1></div>
    <div className="scanwrap"><div className="reader" id="reader" aria-label="Camera view" /><i className="corners" /><i className="beam" /></div>
    {starting && !err && <p className="muted small">Starting camera…</p>}
    {err && <div className="banner warn" role="alert" style={{ marginTop: 12 }}><div className="grow">{err}</div><button className="btn sm" onClick={() => { stop().then(start); }}>Try again</button></div>}
    {matches.length > 0 && <div className="list" style={{ marginTop: 12 }}>{matches.map((m) => <Link key={m.id} className="item" to={`/product/${m.id}`}><Thumb p={m} size={44} /><div className="grow"><div className="title">{m.name}</div><div className="sub">{[m.brand, m.category].filter(Boolean).join(' · ')}</div></div></Link>)}</div>}
    {miss && <div className="banner err" role="alert" style={{ marginTop: 12 }}><div className="grow"><b>Not in your inventory.</b><div className="small">“{miss}” is not registered for this shop. This does not mean the product is fake.</div></div><button className="btn sm" onClick={() => { setMiss(null); busy.current = false; }}>Scan again</button></div>}
    <form className="panel" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); if (manual.trim()) resolve(manual.trim(), 'manual'); }}>
      <Field label="Or search by name, code or barcode"><input className="input code" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Amul butter, FS-8F42A91C or barcode" autoCapitalize="characters" autoComplete="off" /></Field>
      <button className="btn" disabled={!manual.trim()}>Look up</button>
    </form></>;
}

/* ───────── alerts ───────── */
function Alerts() {
  const { navigate, refreshUnread, toast } = useApp();
  const { loading, data, error, reload } = useLoad(() => api.notifications.list(), []);
  const ps = pushState(); const [subbed, setSubbed] = useState(null);
  useEffect(() => { currentSubscription().then((s) => setSubbed(!!s)).catch(() => setSubbed(false)); }, []);
  const open = async (n) => { try { if (!n.read_at) { await api.notifications.markRead([n.id]); refreshUnread(); } } catch {} navigate(n.product_id ? `/product/${n.product_id}` : '/alerts'); };
  const all = async () => { try { await api.notifications.markRead(null); await reload(); refreshUnread(); } catch (e) { toast(e.message, 'err'); } };
  const clearAll = async () => { try { await api.notifications.clear(null); await reload(); refreshUnread(); toast('Alerts cleared'); } catch (e) { toast(e.message, 'err'); } };
  const list = data || []; const unread = list.filter((n) => !n.read_at).length;
  const kindOf = (k) => (k === 'expired' ? 'expired' : k === 'expiry_today' ? 'today' : k === 'expiry_soon' ? 'soon' : k === 'low_stock' ? 'low' : k === 'recall' ? 'expired' : 'fresh');
  return <><div className="page-head"><h1>Alerts</h1><div style={{ display: 'flex', gap: 8 }}>{unread > 0 && <button className="btn sm" onClick={all}>Mark all read</button>}{list.length > 0 && <button className="btn sm" onClick={clearAll}>Clear all</button>}</div></div>
    {subbed === false && <div className="banner"><div className="grow"><b>Get alerts on this device</b><div className="small">{ps === 'needs-install' ? 'On iPhone, add TrustShelf to your Home Screen first, then turn alerts on from there.' : 'Be told when stock is about to expire or run low, even when the app is closed.'}</div></div><Link className="btn sm primary" to="/settings/notifications">Set up</Link></div>}
    {error && <Err msg={error} retry={reload} />}
    {loading && !data ? <p className="muted">Loading…</p> : list.length === 0 ? <Empty title="No alerts yet" action={<Link className="btn" to="/settings/notifications">Notification settings</Link>}>You will see expiring and low-stock items here. Stock is checked three times a day: 8 AM, 2 PM and 8 PM.</Empty>
      : <div className="nlist">{list.map((n, i) => <button key={n.id} onClick={() => open(n)} style={{ '--i': i }} className={`nrow k-${kindOf(n.kind)} ${n.read_at ? '' : 'unread'}`}>
          <span className="bub"><Icon n={n.kind === 'low_stock' ? 'down' : n.kind === 'stock_update' ? 'box' : ['expired', 'recall'].includes(n.kind) ? 'warn' : 'clock'} /></span>
          <div className="grow"><div className="title">{n.title}</div><div className="sub">{n.body}</div><div className="xs muted" style={{ marginTop: 2 }}>{fmtWhen(n.created_at)}</div></div>{!n.read_at && <span className="chip neutral">New</span>}</button>)}</div>}
  </>;
}

/* ───────── settings ───────── */
function StoreForms() {
  const { profile, business, refreshMe, toast } = useApp();
  const [name, setName] = useState(business?.name || ''); const [tz, setTz] = useState(business?.timezone || 'Asia/Kolkata'); const [me, setMe] = useState(profile?.displayName || ''); const [busy, setBusy] = useState('');
  const save = async (k, fn, msg) => { setBusy(k); try { await fn(); await refreshMe(); toast(msg); } catch (e) { toast(e.message, 'err'); } finally { setBusy(''); } };
  return <><form className="panel" onSubmit={(e) => { e.preventDefault(); save('s', () => api.team.updateStore({ name, timezone: tz }), 'Store details saved'); }}>
      <h3 style={{ marginBottom: 10 }}>Store details</h3>
      <Field label="Shop name"><input id="store-name" className="input" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Time zone" hint="Used for the daily expiry checks."><select id="store-tz" className="input" value={tz} onChange={(e) => setTz(e.target.value)}>{['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'].map((z) => <option key={z}>{z}</option>)}</select></Field>
      <button className="btn primary" disabled={busy === 's' || !name.trim()}>{busy === 's' ? 'Saving…' : 'Save store details'}</button></form>
    <form className="panel" onSubmit={(e) => { e.preventDefault(); save('n', () => api.team.updateMyName(me), 'Account saved'); }}>
      <h3 style={{ marginBottom: 10 }}>Your account</h3>
      <Field label="Your name"><input id="my-name" className="input" required maxLength={60} value={me} onChange={(e) => setMe(e.target.value)} /></Field>
      <button className="btn primary" disabled={busy === 'n' || !me.trim()}>{busy === 'n' ? 'Saving…' : 'Save name'}</button></form></>;
}
const OWNER_CAN = ['See stock value, totals and the full dashboard', 'Add, edit and delete products and upload photos', 'Change stock and prices', 'See QR labels and print them', 'Edit shop details and your account', 'Add or remove employees and choose their permissions', 'Import products and manage notifications'];
const EMP_CAN = ['See products, expiry dates and alerts', 'Scan QR codes and search products', 'Change stock (if the owner allows it)', 'Add or edit products (only if the owner allows it)'];
function ModePanel() {
  const { isOwner, switchMode } = useApp();
  const pick = switchMode;
  return <div className="panel modepanel"><h3 style={{ marginBottom: 4 }}>Mode</h3>
    <p className="muted small" style={{ marginBottom: 10 }}>Tap Owner to add, edit, delete and manage the shop. Tap Employee for the limited staff view. Anyone can switch either way.</p>
    {<div className="modesw big" role="group" aria-label="Switch mode"><button aria-pressed={isOwner} onClick={() => pick('owner')}>Owner</button><button aria-pressed={!isOwner} onClick={() => pick('employee')}>Employee</button></div>}
    <div className="rolecols"><div><b>Owner can</b><ul>{OWNER_CAN.map((t) => <li key={t}>{t}</li>)}</ul></div><div><b>Employee can</b><ul>{EMP_CAN.map((t) => <li key={t}>{t}</li>)}</ul></div></div></div>;
}
function Settings() {
  const { profile, business, isOwner, theme, setTheme, toast } = useApp();
  return <><div className="page-head"><h1>Settings</h1></div>
    <div className="panel"><div className="profile"><span className="avatar">{(profile?.displayName || '?').charAt(0).toUpperCase()}</span><div><h3>{profile?.displayName}</h3><div className="muted small">{isOwner ? 'Owner' : 'Employee'} at {business?.name}</div></div></div></div>
    <ModePanel />
    {isOwner && <StoreForms />}
    <div className="panel"><h3 style={{ marginBottom: 10 }}>Appearance</h3><div className="seg" role="group" aria-label="Theme">{[['system', 'Device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => <button key={k} aria-pressed={theme === k} onClick={() => setTheme(k)}>{l}</button>)}</div></div>
    <div className="list" style={{ marginBottom: 16 }}>
      <Link className="item" to="/settings/notifications"><div className="grow"><div className="title">Notifications</div><div className="sub">Turn on alerts, choose what you get, send a test</div></div>›</Link>
      {isOwner && <Link className="item" to="/team"><div className="grow"><div className="title">Team</div><div className="sub">Join code and members</div></div>›</Link>}
      {isOwner && <Link className="item" to="/import"><div className="grow"><div className="title">Import from the old app</div><div className="sub">Bring over products saved on this device</div></div>›</Link>}
    </div>
    {import.meta.env.VITE_DEMO && <button className="btn block" onClick={async () => { await api.auth.signOut(); toast('Signed out'); }}>Sign out</button>}</>;
}
function NotificationSettings() {
  const { toast } = useApp();
  const [ps, setPs] = useState(pushState()); const [sub, setSub] = useState(undefined); const [prefs, setPrefs] = useState(null); const [busy, setBusy] = useState(false); const [result, setResult] = useState(null);
  const refresh = useCallback(async () => { setPs(pushState()); setSub(await currentSubscription().catch(() => null)); }, []);
  useEffect(() => { refresh(); api.prefs.get().then(setPrefs).catch((e) => toast(e.message, 'err')); }, [refresh, toast]);
  const turnOn = async () => { setBusy(true); try { await enablePush(api); toast('Alerts are on for this device'); } catch (e) { if (e.state === 'denied') toast('Notifications are blocked for this site.', 'err'); else toast(e.message || 'Could not turn on alerts.', 'err'); } finally { setBusy(false); refresh(); } };
  const turnOff = async () => { setBusy(true); try { await disablePush(api); toast('Alerts are off for this device'); } finally { setBusy(false); refresh(); } };
  const test = async () => { setBusy(true); setResult(null); try { setResult(await api.push.sendTest()); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  const save = async (next) => { setPrefs(next); try { await api.prefs.save(next); } catch (e) { toast(e.message, 'err'); } };
  return <><div className="page-head"><div><Link to="/settings" className="small muted">← Settings</Link><h1 style={{ marginTop: 6 }}>Notifications</h1></div></div>
    <div className="panel"><h3>This device</h3>
      {ps === 'not-configured' && <div className="banner err" style={{ marginTop: 10 }}>Push is not set up in this build (VITE_VAPID_PUBLIC_KEY is missing). You will still get alerts in the Alerts tab.</div>}
      {ps === 'needs-install' && <div className="banner warn" style={{ marginTop: 10 }}><div className="grow">On iPhone and iPad, alerts only work from the installed app. Tap Share, then <b>Add to Home Screen</b>, open TrustShelf from there, and come back to this screen. Requires iOS 16.4 or newer.</div></div>}
      {ps === 'unsupported' && <div className="banner warn" style={{ marginTop: 10 }}>This browser does not support push alerts. Use Chrome, Edge, Firefox or Safari 16.4+ — or just check the Alerts tab.</div>}
      {ps === 'denied' && <div className="banner warn" style={{ marginTop: 10 }}><div className="grow"><b>Notifications are blocked.</b><div className="small">{isIOS() ? 'Open iOS Settings → TrustShelf → Notifications and allow them.' : 'Tap the lock icon in the address bar → Permissions → Notifications → Allow. On Android you can also open Settings → Apps → TrustShelf → Notifications. Then reload.'}</div></div></div>}
      <p className="muted small" style={{ margin: '10px 0' }}>{sub ? 'Alerts are on for this device.' : sub === null ? 'Alerts are off for this device.' : 'Checking…'}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {sub ? <button className="btn" onClick={turnOff} disabled={busy}>Turn off</button> : <button className="btn primary" onClick={turnOn} disabled={busy || ps !== 'ready'}>Turn on alerts</button>}
        <button className="btn" onClick={test} disabled={busy}>Send test notification</button>
      </div>
      {result && <div className={`banner ${result.pushed > 0 ? '' : 'warn'}`} style={{ marginTop: 12 }} role="status"><div className="grow"><b>{result.pushed > 0 ? `Sent to ${result.pushed} device${result.pushed === 1 ? '' : 's'}.` : 'Saved to your Alerts tab, but no device received a push.'}</b><div className="small">{result.subscriptions === 0 ? 'No device on your account has alerts turned on. Tap “Turn on alerts” on this phone.' : result.failed > 0 ? `${result.failed} failed${result.removed ? `, ${result.removed} expired and removed` : ''}. Turn alerts off and on again.` : 'If nothing appears within a few seconds, check your phone’s notification settings.'}</div></div></div>}
    </div>
    <div className="panel"><h3 style={{ marginBottom: 6 }}>What you get</h3>
      <p className="small muted" style={{ marginBottom: 6 }}>Your shop is checked three times a day, at 8 AM, 2 PM and 8 PM. Alerts go to the owner and every employee of this shop, and nobody else.</p>
      {!prefs ? <p className="muted">Loading…</p> : <>
        <label className="sw"><span><b>Expiry alerts</b><div className="small muted">Expiring soon, today, and expired items still in stock</div></span><input type="checkbox" checked={prefs.expiryEnabled} onChange={(e) => save({ ...prefs, expiryEnabled: e.target.checked })} /></label>
        <label className="sw"><span><b>Low-stock alerts</b><div className="small muted">When a product falls below its alert level</div></span><input type="checkbox" checked={prefs.lowStockEnabled} onChange={(e) => save({ ...prefs, lowStockEnabled: e.target.checked })} /></label>
        <label className="sw"><span><b>Warn me before expiry</b><div className="small muted">Days ahead for “expiring soon”</div></span><select className="input" style={{ width: 90 }} value={prefs.expiryLeadDays} onChange={(e) => save({ ...prefs, expiryLeadDays: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}</select></label></>}
    </div></>;
}
function Team() {
  const { isOwner, toast, profile } = useApp();
  const members = useLoad(() => api.team.listMembers(), []); const code = useLoad(() => (isOwner ? api.team.getJoinCode() : Promise.resolve(null)), [isOwner]);
  if (!isOwner) return <Empty title="Owners only" action={<Link className="btn" to="/settings">Back</Link>}>Only the owner can manage the team.</Empty>;
  const copy = async () => { try { await navigator.clipboard.writeText(code.data); toast('Join code copied'); } catch { toast('Copy failed. Select the code and copy it.', 'err'); } };
  const rotate = async () => { if (!window.confirm('Create a new join code? The old one will stop working.')) return; try { await api.team.rotateJoinCode(); code.reload(); toast('New join code created'); } catch (e) { toast(e.message, 'err'); } };
  const perm = async (m, v) => { try { await api.team.setPermissions(m.id, v); members.reload(); toast('Permissions updated'); } catch (e) { toast(e.message, 'err'); } };
  const remove = async (m) => { if (!window.confirm(`Remove ${m.displayName} from your shop?`)) return; try { await api.team.removeMember(m.id); members.reload(); toast('Removed'); } catch (e) { toast(e.message, 'err'); } };
  return <><div className="page-head"><div><Link to="/settings" className="small muted">← Settings</Link><h1 style={{ marginTop: 6 }}>Team</h1></div></div>
    <div className="panel"><h3>Join code</h3><p className="muted small">Share this with employees. They tap “Join it” the first time they open the app and enter this code.</p>
      <div className="code" style={{ fontSize: 24, fontWeight: 650, letterSpacing: '.08em', margin: '8px 0 12px' }}>{code.data || '…'}</div>
      <div style={{ display: 'flex', gap: 8 }}><button className="btn" onClick={copy} disabled={!code.data}>Copy</button><button className="btn" onClick={rotate}>New code</button></div></div>
    <h2>Members</h2>{members.error && <Err msg={members.error} retry={members.reload} />}
    <div className="list">{(members.data || []).map((m) => <div key={m.id} className="item"><div className="grow"><div className="title">{m.displayName}{m.id === profile.id ? ' (you)' : ''}</div><div className="sub">{m.role === 'owner' ? 'Owner' : 'Employee'} · joined {fmtDate(m.joinedAt?.slice(0, 10))}</div></div>{m.role !== 'owner' && <div className="perms"><label><input type="checkbox" checked={m.canAdjustStock} onChange={(e) => perm(m, { canAdjustStock: e.target.checked, canEditProducts: m.canEditProducts })} /> Change stock</label><label><input type="checkbox" checked={m.canEditProducts} onChange={(e) => perm(m, { canAdjustStock: m.canAdjustStock, canEditProducts: e.target.checked })} /> Add, edit, delete products</label><button className="btn sm danger" onClick={() => remove(m)}>Remove</button></div>}</div>)}</div></>;
}
function ImportLocal() {
  const { isOwner, toast, navigate } = useApp();
  const [demo, setDemo] = useState(false); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
  let local = []; try { local = JSON.parse(localStorage.getItem('fs_products') || '[]'); } catch {}
  const real = local.filter((p) => !p.isDemo); const count = demo ? local.length : real.length;
  if (!isOwner) return <Empty title="Owners only" action={<Link className="btn" to="/settings">Back</Link>}>Only the owner can import products.</Empty>;
  const run = async () => { setBusy(true); try { const items = (demo ? local : real).map((p) => ({ ...p, includeDemo: !!demo })); setDone(await api.products.importLocal(items)); toast('Import finished'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return <><div className="page-head"><div><Link to="/settings" className="small muted">← Settings</Link><h1 style={{ marginTop: 6 }}>Import from the old app</h1></div></div>
    <div className="panel"><p>The old TrustShelf kept products only in the browser. This reads what is saved in <b>this browser</b> and copies it to your shop. Nothing on this device is deleted, and products already imported are skipped.</p>
      {local.length === 0 ? <div className="banner warn">No old data found in this browser. Open this page in the same browser where you used the old app.</div> : <>
        <p className="num"><b>{real.length}</b> of your products · <b>{local.length - real.length}</b> sample products</p>
        <label className="sw" style={{ borderBottom: 0, padding: '6px 0' }}><span>Include sample products</span><input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} /></label>
        <button className="btn primary" onClick={run} disabled={busy || count === 0 || !!done}>{busy ? 'Importing…' : `Import ${count} product${count === 1 ? '' : 's'}`}</button></>}
      {done && <div className="banner" style={{ marginTop: 14 }} role="status"><div className="grow"><b>{done.inserted} imported, {done.skipped} skipped.</b></div><button className="btn sm" onClick={() => navigate('/')}>View inventory</button></div>}
    </div></>;
}
