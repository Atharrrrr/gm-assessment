// @ts-check
// FEAT-36: furniture and fittings for the floor plan, so a person can read each room at a glance. Pure: rooms in, outlines out (local metres).
import { inRing, frameOf, sidesOf, depthIn, deepest } from '../../engine/layout/plate.js';

/** @typedef {[number, number]} XY */
/** @typedef {import('../../engine/p3.d.ts').Room} Room */
/** @typedef {{ p: XY[], open?: boolean, c?: 'water'|'green' }} Shape p = points; open = a line; c = fill */

const disc = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r) => /** @type {XY[]} */ (Array.from({ length: 10 }, (_, i) => [x + r * Math.cos(i * Math.PI / 5), y + r * Math.sin(i * Math.PI / 5)]));
const rect = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h) => /** @type {XY[]} */ ([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const MAX = 60; // most pieces in one room

/** What a space of the programme looks like inside. */
const LOOK = /** @type {Record<string, string>} */ (Object.fromEntries(Object.entries({
  lobby: 'lobby reception', gym: 'gym', pool: 'pool', desks: 'cowork library mgmt business bank clinic salon suite', table: 'meeting conference training party', tables: 'restaurant cafe canteen food bar skybar lounge',
  big: 'ballroom event prefunction', wc: 'toilets showers sauna', shelves: 'shops minimart grocer anchor giftshop shop', seats: 'cinema cinemas', trees: 'roof pet', play: 'kids games', beds: 'spa', truck: 'loading',
  boxes: 'store plant server laundry linen boh staff kitchen mail refuse luggage bike',
}).flatMap(([k, ids]) => ids.split(' ').map((id) => [id, k]))));

/** A room seen in its own frame: x along the wall, y into the room. */
function tool(/** @type {XY[]} */ poly, /** @type {ReturnType<typeof frameOf>} */ f, /** @type {XY[][]} */ avoid = []) {
  const q = poly.map(f.to), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  /** @type {Shape[]} */ const out = [];
  const no = avoid.map((r) => r.map(f.to)), inside = (/** @type {XY[]} */ r) => r.every((p) => inRing(q, p)) && (!no.length || ![...r, /** @type {XY} */ ([(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2])].some((p) => no.some((z) => inRing(z, p))));
  const add = (/** @type {XY[]} */ p, /** @type {Omit<Shape, 'p'>} */ o = {}) => { out.push({ p: p.map(f.from), ...o }); };
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, out, inside, add,
    /** Put a w × h piece at the first place that fits: the left wall, then the right wall, from the front to the back. @param {number} w @param {number} h @param {number} [g] gap to the wall @param {number} [from] @returns {{ x: number, y: number, right: boolean }|null} */
    wall(w, h, g = 0.12, from = 0.3) { for (let y = y0 + from; y + h <= y1; y += 0.3) for (const right of [false, true]) { const x = right ? x1 - g - w : x0 + g; if (inside(rect(x, y, w, h))) { add(rect(x, y, w, h)); return { x, y, right }; } }
      for (let y = y0 + from; y + h <= y1; y += 0.3) for (let x = x0 + g; x + w <= x1; x += 0.3) if (inside(rect(x, y, w, h))) { add(rect(x, y, w, h)); return { x, y, right: x + w / 2 > (x0 + x1) / 2 }; } // a slanted room
      return null; },
    /** Repeat a piece over the room. @param {number} w @param {number} h @param {number} gx @param {number} gy @param {(x: number, y: number) => void} draw1 @param {number} [m] margin */
    grid(w, h, gx, gy, draw1, m = 0.6) {
      const nx = Math.max(1, Math.floor((x1 - x0 - 2 * m + gx) / (w + gx))), ny = Math.max(1, Math.floor((y1 - y0 - 2 * m + gy) / (h + gy))), sx = x0 + (x1 - x0 - nx * w - (nx - 1) * gx) / 2, sy = y0 + (y1 - y0 - ny * h - (ny - 1) * gy) / 2;
      let k = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = sx + i * (w + gx), y = sy + j * (h + gy); if (k < MAX && inside(rect(x - 0.2, y - 0.2, w + 0.4, h + 0.4))) { k++; draw1(x, y); } }
    } };
}
/** @typedef {ReturnType<typeof tool>} Tool */
const seatsRound = (/** @type {Tool} */ T, /** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ r, /** @type {number} */ n) => { T.add(disc(cx, cy, r)); for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n + 0.4; T.add(disc(cx + (r + 0.25) * Math.cos(a), cy + (r + 0.25) * Math.sin(a), 0.17)); } };

/** @param {string} k @param {Tool} T */
function draw(k, T) {
  switch (k) {
    case 'bed': case 'sleep': {
      const w = Math.min(T.w, T.h) > 2.9 ? 1.6 : 1.35, b = T.wall(2, w, 0.1, 0.5);
      if (b) { const px = b.right ? b.x + 1.5 : b.x + 0.1, fx = b.right ? b.x + 1.35 : b.x + 0.65; T.add(rect(px, b.y + 0.12, 0.4, w / 2 - 0.18)); T.add(rect(px, b.y + w / 2 + 0.06, 0.4, w / 2 - 0.18)); T.add([[fx, b.y], [fx, b.y + w]], { open: true }); }
      break;
    }
    case 'living': {
      const s = T.wall(0.85, 1.9, 0.12, 0.6);
      if (s) { T.add(rect(s.right ? s.x + 0.62 : s.x, s.y, 0.23, 1.9)); const tx = s.right ? s.x - 1 : s.x + 1.3; if (T.inside(rect(tx, s.y + 0.5, 0.55, 0.9))) T.add(rect(tx, s.y + 0.5, 0.55, 0.9)); }
      if (T.h > 5 && T.w * T.h > 18) { const cx = (T.x0 + T.x1) / 2, cy = T.y0 + Math.min(4.2, T.h * 0.62); if (T.inside(rect(cx - 0.8, cy - 0.8, 1.6, 1.6))) seatsRound(T, cx, cy, 0.45, 4); }
      break;
    }
    case 'bath': { const s = T.wall(0.85, 0.85, 0.06, 0.06); if (s) T.add([[s.x, s.y], [s.x + 0.85, s.y + 0.85]], { open: true }); const w = T.wall(0.4, 0.6, 0.06, 1.05); if (w) T.add(disc(w.x + 0.2, w.y + 0.32, 0.15)); T.wall(0.45, 0.4, 0.06, 1.75); break; }
    case 'kitchen': case 'pantry': {
      const back = T.y1 - 0.62, n = Math.max(0.8, T.w - 0.2), r = rect(T.x0 + 0.1, back, n, 0.56);
      if (T.inside(r)) { T.add(r); T.add(disc(T.x0 + 0.45, back + 0.28, 0.14)); T.add(disc(T.x0 + 0.8, back + 0.28, 0.14)); if (n > 1.6) T.add(rect(T.x0 + n - 0.55, back + 0.12, 0.45, 0.34)); }
      else { const s = T.wall(0.58, Math.max(1, T.h - 0.4), 0.06, 0.1); if (s) { T.add(disc(s.x + 0.29, s.y + 0.4, 0.14)); T.add(disc(s.x + 0.29, s.y + 0.75, 0.14)); } }
      break;
    }
    case 'desks': T.grid(1.4, 1.5, 1.1, 1.3, (x, y) => { T.add(rect(x, y, 1.4, 0.7)); T.add(rect(x, y + 0.8, 1.4, 0.7)); T.add(disc(x + 0.7, y - 0.25, 0.2)); T.add(disc(x + 0.7, y + 1.75, 0.2)); }, 0.8); break;
    case 'table': { const w = Math.max(1, T.w - 2.4), h = Math.max(0.8, Math.min(1.6, T.h - 2.4)), x = (T.x0 + T.x1 - w) / 2, y = (T.y0 + T.y1 - h) / 2; if (T.inside(rect(x, y, w, h))) { T.add(rect(x, y, w, h)); for (let i = 0.35; i < w && i < 30; i += 0.7) { T.add(disc(x + i, y - 0.3, 0.2)); T.add(disc(x + i, y + h + 0.3, 0.2)); } } break; }
    case 'tables': T.grid(1.5, 1.5, 0.6, 0.6, (x, y) => seatsRound(T, x + 0.75, y + 0.75, 0.42, 4)); break;
    case 'big': T.grid(2.6, 2.6, 0.5, 0.5, (x, y) => seatsRound(T, x + 1.3, y + 1.3, 0.8, 8)); break;
    case 'gym': T.grid(0.8, 1.8, 0.9, 0.8, (x, y) => { T.add(rect(x, y, 0.8, 1.8)); T.add(rect(x + 0.1, y + 0.1, 0.6, 0.3)); }); break;
    case 'boxes': { const n = Math.min(2.2, Math.max(0.8, T.h - 1.6)); T.grid(0.7, n, 0.9, 0.9, (x, y) => T.add(rect(x, y, 0.7, n)), 0.4); break; }
    case 'shelves': { const n = Math.min(5, Math.max(1.2, T.h - 2.6)); T.grid(0.6, n, 1.5, 1.6, (x, y) => T.add(rect(x, y, 0.6, n)), 1); break; }
    case 'wc': T.grid(0.9, 1.4, 0, 1.3, (x, y) => { T.add(rect(x, y, 0.9, 1.4)); T.add(disc(x + 0.45, y + 1, 0.18)); }, 0.3); break;
    case 'seats': T.grid(0.55, 0.55, 0.08, 0.5, (x, y) => T.add(rect(x, y, 0.55, 0.55)), 1.2); break;
    case 'beds': T.grid(0.8, 1.9, 1.2, 0.9, (x, y) => { T.add(rect(x, y, 0.8, 1.9)); T.add(disc(x + 0.4, y + 0.25, 0.16)); }); break;
    case 'play': T.grid(1.4, 1.4, 0.8, 0.8, (x, y) => T.add(disc(x + 0.7, y + 0.7, 0.6))); break;
    case 'trees': T.grid(2, 2, 1, 1, (x, y) => T.add(disc(x + 1, y + 1, 0.9), { c: 'green' })); break;
    case 'truck': { const r = rect((T.x0 + T.x1) / 2 - 1.2, T.y0 + 0.8, 2.4, 6); if (T.inside(r)) { T.add(r); T.add(rect(r[0][0], r[0][1], 2.4, 1.4)); } break; }
    case 'pool': {
      const w = Math.max(2, T.w - 3.2), h = Math.max(2, T.h - 3.2);
      for (const k1 of [1, 0.85, 0.7, 0.55, 0.4]) for (const dy of [0, -0.12, 0.12]) {
        const x = (T.x0 + T.x1 - w * k1) / 2, y = (T.y0 + T.y1 - h * k1) / 2 + dy * T.h, r = rect(x, y, w * k1, h * k1); if (!T.inside(r)) continue;
        T.add(r, { c: 'water' }); for (let i = 1; i < 3; i++) T.add(w >= h ? [[x + 0.4, y + h * k1 * i / 3], [x + w * k1 - 0.4, y + h * k1 * i / 3]] : [[x + w * k1 * i / 3, y + 0.4], [x + w * k1 * i / 3, y + h * k1 - 0.4]], { open: true });
        return;
      }
      break;
    }
    case 'lobby': { // reception desk at the back, sofas in front
      const n = Math.min(4, T.w * 0.35), y = T.y0 + T.h * 0.66, x = (T.x0 + T.x1 - n) / 2; if (T.inside(rect(x, y, n, 0.7))) { T.add(rect(x, y, n, 0.7)); T.add(disc(x + n / 2, y + 1.05, 0.2)); }
      for (let gx = T.x0 + 1.4; gx + 2 < T.x1 - 1; gx += 4.5) { const gy = T.y0 + T.h * 0.22; if (gy + 2 < y && T.inside(rect(gx, gy, 2, 2))) { T.add(rect(gx, gy, 0.7, 2)); T.add(rect(gx + 1.3, gy, 0.7, 2)); T.add(disc(gx + 1, gy + 1, 0.25)); } }
    }
  }
}

/** The frame of a room: along its façade, else along its longest side. @param {Room} r */
const frameFor = (r) => (r.fr ? frameOf({ a: [r.fr[0], r.fr[1]], u: [r.fr[2], r.fr[3]], n: [-r.fr[3], r.fr[2]] }) : frameOf(sidesOf(/** @type {XY[]} */ (r.poly)).reduce((b, e) => (e.L > b.L ? e : b))));
/** Furniture of one room. @param {Room} r @returns {Shape[]} */
export function furnish(r) {
  if (r.kind === 'corridor' || r.kind === 'free') return [];
  if (r.kind === 'core') return (r.parts ?? []).flatMap((p) => coreLines(p.k, /** @type {XY[]} */ (p.poly)));
  const f = frameFor(r), inUnit = /** @type {Record<string, string>} */ ({ work: 'desks', meet: 'table', sales: 'shelves', store: 'boxes' });
  if (r.kind === 'unit') return (r.parts ?? []).flatMap((p, i, all) => { if (p.poly.length < 3) return []; const T = tool(/** @type {XY[]} */ (p.poly), r.fr ? f : frameOf(sidesOf(/** @type {XY[]} */ (p.poly)).reduce((b, e) => (e.L > b.L ? e : b))), !r.fr ? all.slice(i + 1).map((z) => /** @type {XY[]} */ (z.poly)) : []); draw(inUnit[p.k] ?? p.k, T); return T.out; });
  const T = tool(/** @type {XY[]} */ (r.poly), f);
  draw(LOOK[r.kind === 'lobby' ? 'lobby' : r.ref ?? ''] ?? (r.kind === 'service' ? 'boxes' : 'table'), T);
  return T.out;
}
/** Stair treads and lift crosses. @param {string} k @param {XY[]} p @returns {Shape[]} */
function coreLines(k, p) {
  if (p.length < 4) return [];
  const [a, b, c, d] = p, mix = (/** @type {XY} */ m, /** @type {XY} */ n, /** @type {number} */ t) => /** @type {XY} */ ([m[0] + (n[0] - m[0]) * t, m[1] + (n[1] - m[1]) * t]);
  if (k === 'lift') return [{ p: [a, c], open: true }, { p: [b, d], open: true }];
  if (k !== 'stair') return [];
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), ad = Math.hypot(d[0] - a[0], d[1] - a[1]), long = ab >= ad, n = Math.max(3, Math.floor(Math.max(ab, ad) / 0.3));
  /** @type {Shape[]} */ const out = [];
  for (let i = 2; i < n - 1; i++) out.push({ p: long ? [mix(a, b, i / n), mix(d, c, i / n)] : [mix(a, d, i / n), mix(b, c, i / n)], open: true });
  out.push({ p: long ? [mix(a, d, 0.5), mix(b, c, 0.5)] : [mix(a, b, 0.5), mix(d, c, 0.5)], open: true });
  return out;
}
/** Window lines: the outside walls of a room, kept clear of its corners. @param {Room} r @param {XY[]} plate @returns {[XY, XY][]} */
export function windows(r, plate) {
  if (!r.daylight || r.kind === 'core') return [];
  return sidesOf(/** @type {XY[]} */ (r.poly)).flatMap((e) => {
    if (e.L < 1.4 || Math.abs(depthIn(plate, [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2])) > 0.08) return [];
    const m = Math.min(0.6, e.L * 0.2); return [/** @type {[XY, XY]} */ ([[e.a[0] + m * e.u[0], e.a[1] + m * e.u[1]], [e.b[0] - m * e.u[0], e.b[1] - m * e.u[1]]])];
  });
}
/** Door: the opening, and the leaf with its swing. @param {Room} r @returns {{ gap: XY[], leaf: XY[] }|null} */
export function doorOf(r) {
  if (!r.door || r.kind === 'corridor' || r.kind === 'core') return null;
  const [x, y, ux, uy] = r.door, w = r.kind === 'unit' ? 0.9 : 1.2, c = deepest(/** @type {XY[]} */ (r.poly)).p, s = (c[0] - x) * -uy + (c[1] - y) * ux > 0 ? 1 : -1, nx = -uy * s, ny = ux * s;
  const a = /** @type {XY} */ ([x - ux * w / 2, y - uy * w / 2]), b = /** @type {XY} */ ([x + ux * w / 2, y + uy * w / 2]);
  const arc = Array.from({ length: 6 }, (_, i) => { const t = (i / 5) * Math.PI / 2; return /** @type {XY} */ ([a[0] + w * (Math.cos(t) * ux + Math.sin(t) * nx), a[1] + w * (Math.cos(t) * uy + Math.sin(t) * ny)]); });
  return { gap: [a, b], leaf: [...arc, a] };
}
