// WCAG AA check of every text/background token pair in both themes.
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const grab = (block) => Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const light = grab(css.match(/:root\s*\{([\s\S]*?)\n\}/)[1]);
const dark = grab(css.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)[1]);
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const pairs = [['ink', 'bg'], ['ink', 'surface'], ['muted', 'bg'], ['muted', 'surface'], ['muted', 'sunk'], ['accent', 'bg'], ['accent', 'surface'], ['on-accent', 'accent'], ['ink', 'accent-tint'], ['accent', 'accent-tint'],
  ['fresh', 'fresh-tint'], ['soon', 'soon-tint'], ['today', 'today-tint'], ['expired', 'expired-tint'], ['low', 'low-tint'], ['fresh', 'surface'], ['expired', 'surface'], ['ink', 'soon-tint'], ['ink', 'expired-tint']];
let bad = 0;
for (const [name, t] of [['light', light], ['dark', dark]]) for (const [fg, bg] of pairs) { const r = ratio(t[fg], t[bg]); const ok = r >= 4.5; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(5)} ${fg} on ${bg}: ${r.toFixed(2)}`); }
console.log(bad ? `\n${bad} pair(s) below 4.5:1` : '\nAll pairs >= 4.5:1'); process.exit(bad ? 1 : 0);
