// Original pack illustrations (generic shapes, no brand artwork) used by the preview and sample products.
const wrap = (hue, body, name, sub) => {
  const c = `hsl(${hue} 66% 46%)`, d = `hsl(${hue} 70% 28%)`, l = `hsl(${hue} 80% 70%)`;
  const words = String(name).replace(/\d.*$/, '').trim().split(/\s+/);
  const t1 = (words[0] || '').slice(0, 10), t2 = words.slice(1, 3).join(' ').slice(0, 12);
  const label = (x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height="52" rx="9" fill="#fff" opacity=".95"/><text x="${x + w / 2}" y="${y + 23}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="16" fill="${d}">${t1}</text><text x="${x + w / 2}" y="${y + 41}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="600" font-size="11.5" fill="#444">${t2 || sub}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs>
<radialGradient id="bg" cx=".5" cy=".38" r=".8"><stop offset="0" stop-color="hsl(${hue} 90% 97%)"/><stop offset="1" stop-color="hsl(${hue} 55% 87%)"/></radialGradient>
<linearGradient id="b" x1="0" x2="1"><stop offset="0" stop-color="${l}"/><stop offset=".35" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
<linearGradient id="m" x1="0" x2="1"><stop offset="0" stop-color="#e9ecef"/><stop offset=".5" stop-color="#9aa3ab"/><stop offset="1" stop-color="#d5dade"/></linearGradient></defs>
<rect width="240" height="240" fill="url(#bg)"/><ellipse cx="120" cy="214" rx="68" ry="9" fill="#000" opacity=".16"/>${body(label, d)}</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
};
const S = {
  pouch: (L) => `<path d="M60 44h120l6 14-5 140a10 10 0 0 1-10 10H69a10 10 0 0 1-10-10L54 58z" fill="url(#b)"/><path d="M60 44h120l6 14H54z" fill="#000" opacity=".16"/><path d="M60 52h120M60 202h120" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-dasharray="3 3"/><path d="M74 66c-4 40-4 90 0 128" stroke="#fff" stroke-opacity=".3" stroke-width="6" stroke-linecap="round" fill="none"/>${L(78, 104, 84)}`,
  bottle: (L) => `<rect x="102" y="26" width="36" height="22" rx="6" fill="url(#m)"/><path d="M104 48h32v18c0 10 28 14 28 40v90a12 12 0 0 1-12 12H88a12 12 0 0 1-12-12v-90c0-26 28-30 28-40z" fill="url(#b)"/><path d="M92 112c-3 24-3 56 0 84" stroke="#fff" stroke-opacity=".4" stroke-width="6" stroke-linecap="round" fill="none"/>${L(86, 118, 68)}`,
  jar: (L) => `<rect x="66" y="36" width="108" height="32" rx="9" fill="url(#m)"/><rect x="58" y="64" width="124" height="142" rx="26" fill="url(#b)"/><path d="M74 88c-4 30-4 76 0 104" stroke="#fff" stroke-opacity=".4" stroke-width="7" stroke-linecap="round" fill="none"/>${L(76, 112, 88)}`,
  carton: (L) => `<path d="M72 36h96l16 40v118a12 12 0 0 1-12 12H68a12 12 0 0 1-12-12V76z" fill="url(#b)"/><path d="M72 36l-16 40h128l-16-40z" fill="#000" opacity=".2"/><rect x="92" y="28" width="56" height="10" rx="3" fill="url(#m)"/>${L(72, 112, 96)}`,
  box: (L, d) => `<path d="M52 66l22-20h124l-22 20z" fill="#fff" opacity=".55"/><rect x="52" y="66" width="136" height="136" rx="9" fill="url(#b)"/><path d="M188 66l22-20v136l-22 20z" fill="${d}"/><rect x="52" y="66" width="136" height="20" fill="#000" opacity=".14"/>${L(68, 106, 104)}`,
  bread: (L) => `<path d="M46 108c0-42 32-66 74-66s74 24 74 66c0 8-4 12-10 12v70a14 14 0 0 1-14 14H70a14 14 0 0 1-14-14v-70c-6 0-10-4-10-12z" fill="url(#b)"/><path d="M74 62c-10 10-14 22-14 40" stroke="#fff" stroke-opacity=".4" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M92 76v28M122 72v32M152 76v28" stroke="#000" stroke-opacity=".18" stroke-width="5" stroke-linecap="round"/>${L(76, 128, 88)}`,
  cup: (L) => `<path d="M66 72h108l-12 126a12 12 0 0 1-12 10H90a12 12 0 0 1-12-10z" fill="url(#b)"/><rect x="60" y="56" width="120" height="22" rx="8" fill="url(#m)"/><path d="M82 92c2 30 4 60 8 90" stroke="#fff" stroke-opacity=".4" stroke-width="6" stroke-linecap="round" fill="none"/>${L(80, 118, 80)}`,
  can: (L) => `<path d="M76 54h88v140c0 10-20 16-44 16s-44-6-44-16z" fill="url(#b)"/><ellipse cx="120" cy="54" rx="44" ry="10" fill="url(#m)"/><ellipse cx="120" cy="54" rx="30" ry="6" fill="#000" opacity=".15"/><path d="M88 74c-3 30-3 80 0 112" stroke="#fff" stroke-opacity=".45" stroke-width="7" stroke-linecap="round" fill="none"/>${L(82, 100, 76)}`,
  tube: (L) => `<path d="M84 34h72l8 22H76z" fill="url(#m)"/><path d="M76 56h88l-8 134a12 12 0 0 1-12 12H96a12 12 0 0 1-12-12z" fill="url(#b)"/><rect x="96" y="202" width="48" height="12" rx="4" fill="#fff"/><path d="M92 74c-1 30-1 80 2 110" stroke="#fff" stroke-opacity=".4" stroke-width="6" stroke-linecap="round" fill="none"/>${L(86, 100, 68)}`,
  sack: (L) => `<path d="M70 46c10 8 90 8 100 0l16 24 6 126a12 12 0 0 1-12 12H60a12 12 0 0 1-12-12l6-126z" fill="url(#b)"/><path d="M70 46c10 8 90 8 100 0" stroke="#000" stroke-opacity=".25" stroke-width="3" fill="none" stroke-dasharray="2 5"/><path d="M62 80c-3 36-3 80 2 108" stroke="#fff" stroke-opacity=".35" stroke-width="7" stroke-linecap="round" fill="none"/>${L(76, 104, 88)}`,
  tray: () => `<rect x="38" y="104" width="164" height="90" rx="14" fill="hsl(34 40% 66%)"/>${[0, 1, 2, 3, 4].map((i) => `<ellipse cx="${62 + i * 29}" cy="132" rx="13" ry="17" fill="#FBF1DC"/><ellipse cx="${62 + i * 29}" cy="168" rx="13" ry="17" fill="#F6E6C6"/>`).join('')}<rect x="38" y="104" width="164" height="14" rx="7" fill="#000" opacity=".1"/>`,
};
export const art = (shape, hue, name, sub = '') => wrap(hue, S[shape] || S.pouch, name, sub);

const SHAPE_WORDS = [
  [/milk|juice|oil|water|cola|sprite|thums|soda|drink|sauce|ketchup|vinegar|shampoo|wash|cleaner|syrup|lassi/i, 'bottle'],
  [/jam|honey|pickle|spread|butter|ghee|peanut/i, 'jar'],
  [/bread|bun|pav|cake|rusk/i, 'bread'],
  [/rice|atta|flour|sugar|salt|dal|pulse|wheat|besan|rava|poha/i, 'sack'],
  [/egg/i, 'tray'], [/curd|yogh?urt|paneer|cheese|cup/i, 'cup'], [/can\b/i, 'can'],
  [/tea|coffee|biscuit|cookie|cereal|oats|flakes|masala|spice|powder|soap|box|pack/i, 'box'],
  [/paste|toothpaste|cream|gel|tube/i, 'tube'],
];
export const guessShape = (name = '', category = '') => { const s = `${name} ${category}`; const m = SHAPE_WORDS.find(([re]) => re.test(s)); return m ? m[1] : 'pouch'; };
const hueOf = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
export const fallbackArt = (name, category, brand) => art(guessShape(name, category), hueOf(name || '?'), name || '?', brand || '');
