// Real filaments. A palette colour that matches one of these is that
// filament: the preview gives it the right finish (silk shine, matte,
// translucency) and the print kit names it.
// finish: 'glossy' | 'matte' | 'silk' | 'translucent'
import { BRANDS } from './filament-brands.js';

// Filaments on the own shelf (always offered)
export const FILAMENTS = [
  { name: 'Transparent orange', short: 'orange', hex: '#ff7418', finish: 'translucent' },
  { name: 'Eryone Silk Gold', short: 'gold', hex: '#d9a440', finish: 'silk' },
  { name: 'Eryone Silk Copper', short: 'copper', hex: '#b5643a', finish: 'silk' },
  // coextruded: two colours side by side in one strand (Seide zweifarbig)
  { name: 'Silk dual blue/red', short: 'blue_red', hex: '#6a3aa0', finish: 'silk', dual: ['#2456d6', '#c8202c'] },
  { name: 'Silk dual blue/black', short: 'blue_black', hex: '#1c2c5c', finish: 'silk', dual: ['#2456d6', '#141418'] },
];

export { BRANDS };
export const BRAND_IDS = Object.keys(BRANDS);

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
// every maker colour as a filament: { brand, line, name, short, hex, finish, dual? }
const BRAND_FILAMENTS = {};
for (const [id, b] of Object.entries(BRANDS)) {
  BRAND_FILAMENTS[id] = b.colours.map(([line, colour, hex, finish, dual]) => ({
    brand: id, line, colour, name: `${b.name} ${line} ${colour}`, short: slug(`${id} ${colour}`), hex, finish, ...(dual ? { dual } : {}),
  }));
}
export function brandFilaments(id) { return BRAND_FILAMENTS[id] || []; }

// Makers picked in the Colour block: their colours win when two makers share a hex
let active = [];
export function setActiveBrands(ids) { active = (ids || []).filter((id) => BRANDS[id]); }

export function filamentFor(hex) {
  const h = String(hex || '').toLowerCase();
  const own = FILAMENTS.find((f) => f.hex === h);
  if (own) return own;
  for (const id of [...active, ...BRAND_IDS]) {
    const f = BRAND_FILAMENTS[id].find((x) => x.hex === h);
    if (f) return f;
  }
  return null;
}

// "colour 2 (#d9a440)" -> "colour 2 (Eryone Silk Gold, #d9a440)"
export function colourLabel(hex) {
  const f = filamentFor(hex);
  return f ? `${f.name}, ${hex}` : hex;
}

// ---------- nearest filament (CIEDE2000) ----------
function lab(hex) {
  const h = String(hex).replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), Y = f(r * 0.2126 + g * 0.7152 + b * 0.0722),
    Z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
export function deltaE(hexA, hexB) {
  const [L1, a1, b1] = lab(hexA), [L2, a2, b2] = lab(hexB), rad = Math.PI / 180;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = a1 * (1 + G), a2p = a2 * (1 + G), C1 = Math.hypot(a1p, b1), C2 = Math.hypot(a2p, b2);
  let h1 = Math.atan2(b1, a1p) / rad; if (h1 < 0) h1 += 360;
  let h2 = Math.atan2(b2, a2p) / rad; if (h2 < 0) h2 += 360;
  let dh = 0;
  if (C1 * C2) { dh = h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dL = L2 - L1, dC = C2 - C1, dH = 2 * Math.sqrt(C1 * C2) * Math.sin(dh / 2 * rad);
  const Lb = (L1 + L2) / 2, Cp = (C1 + C2) / 2;
  let hb = h1 + h2;
  if (C1 * C2) { if (Math.abs(h1 - h2) > 180) hb += hb < 360 ? 360 : -360; hb /= 2; }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const RC = 2 * Math.sqrt(Cp ** 7 / (Cp ** 7 + 25 ** 7)), dTh = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const SL = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2), SC = 1 + 0.045 * Cp, SH = 1 + 0.015 * Cp * T;
  const RT = -Math.sin(2 * dTh * rad) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

// How far a filament is from a wanted colour, for snapping. CIEDE2000 alone
// ranks a dull grey close to a dark colourful tone (a dark teal comes out
// "nearest" to dark grey), so for colourful targets losing the colour and
// drifting in hue cost extra: a teal should become a green or turquoise.
function matchCost(hex, f) {
  const [, a1, b1] = lab(hex), [, a2, b2] = lab(f);
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const w = Math.min(1, Math.max(0, (C1 - 6) / 10)); // 0 for greys, 1 for real colours
  // only a filament clearly duller than the target loses its colour: below 60 %
  // of the target's chroma (at least 20, so a grey never stands in for a dark
  // teal); a slightly less saturated red is still red
  let cost = deltaE(hex, f) + w * 2 * Math.max(0, Math.min(C1, Math.max(20, 0.6 * C1)) - C2);
  if (C2 > 5) {
    let dh = Math.abs(Math.atan2(b1, a1) - Math.atan2(b2, a2)) * 180 / Math.PI;
    if (dh > 180) dh = 360 - dh;
    cost += w * 6 * (dh / 30) ** 2;
  }
  return cost;
}

// Palette -> plain (glossy or matte, one colour) filaments of the given makers.
// The colours in use (the first `count`) are matched together: the cheapest
// overall choice where different colours get different filaments (a repeat
// costs a lot, so it happens only when a maker has nothing else close) and
// their dark-to-light order is kept, so height colouring still reads the same.
// The spare palette slots are matched after them. Equal colours stay equal; a
// colour that already is one of their filaments (or a shelf filament) is kept.
export function snapPalette(palette, ids, count = palette.length) {
  const pool = ids.flatMap((id) => BRAND_FILAMENTS[id] || []);
  const plain = pool.filter((f) => !f.dual && (f.finish === 'glossy' || f.finish === 'matte'));
  if (!plain.length) return [...palette];
  const low = palette.map((h) => String(h).toLowerCase());
  const chosen = new Map(); // wanted hex -> filament hex
  for (const h of low) {
    const keep = pool.find((f) => f.hex === h)?.hex || (FILAMENTS.some((f) => f.hex === h) ? h : null);
    if (keep) chosen.set(h, keep);
  }
  const L = (h) => lab(h)[0];
  const FLIP = 15;
  // a repeat among the colours in use loses a colour from the design
  function matchTogether(todo, keepOrder) {
    const REPEAT = keepOrder ? 40 : 12;
    const taken = new Set(chosen.values());
    const cands = todo.map((h) => plain.map((f) => ({ hex: f.hex, cost: matchCost(h, f.hex) + (taken.has(f.hex) ? REPEAT : 0), L: L(f.hex) }))
      .sort((a, b) => a.cost - b.cost).slice(0, 8));
    const tL = todo.map(L);
    let best = Infinity, bestPick = null;
    const pick = [];
    (function search(i, cost) {
      if (cost >= best) return;
      if (i === todo.length) { best = cost; bestPick = [...pick]; return; }
      for (const c of cands[i]) {
        let add = c.cost;
        for (let j = 0; j < i; j++) {
          if (pick[j].hex === c.hex) add += REPEAT;
          // a clearly darker wanted colour turned into a lighter filament
          else if (keepOrder && (tL[j] - tL[i]) * (pick[j].L - c.L) < 0 && Math.abs(tL[j] - tL[i]) > 4) add += FLIP;
        }
        pick.push(c); search(i + 1, cost + add); pick.pop();
      }
    })(0, 0);
    todo.forEach((h, i) => chosen.set(h, bestPick[i].hex));
  }
  const used = [...new Set(low.slice(0, count))].filter((h) => !chosen.has(h));
  matchTogether(used, true);
  matchTogether([...new Set(low.slice(count))].filter((h) => !chosen.has(h)), false);
  return low.map((h) => chosen.get(h));
}
