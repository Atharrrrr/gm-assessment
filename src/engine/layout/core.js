// @ts-check
// FEAT-33: the building core (lifts, stairs, shafts): its size, its place on the plate, and its inner parts. Sizes are design practice (A), not law.
import { box, deepest, depthIn, sidesOf, frameOf, ringA } from './plate.js';

/** @typedef {[number, number]} XY */
/** @typedef {{ ring: XY[], c: XY, u: XY, w: number, h: number, depth: number, central: boolean, lifts: number, stairs: number }} Core */
export const HIGH_RISE_M = 23;                       // V: MR33 (high-rise from 23 m)
const LIFT = 2.3, STAIR_W = 5.2, ROW = 2.6, LOBBY = 2.4; // A: lift shaft, stair length, row depth, lift-lobby depth (m)

/** Lifts and stairs the building needs. A: one lift per 9,000 m² (hotel and office 6,000 m²), two from 9 floors, a fire lift in a high-rise (MR33).
 * @param {{ floors: number, gfa: number, type: string, heightM: number }} o */
export function coreNeeds(o) {
  const high = o.heightM >= HIGH_RISE_M, per = o.type === 'hotel' || o.type === 'office' ? 6000 : 9000;
  const lifts = o.floors <= 1 ? 0 : Math.min(8, Math.max(high ? 3 : o.floors > 8 ? 2 : 1, Math.ceil(o.gfa / per) + (high ? 1 : 0)));
  return { lifts, stairs: high || o.gfa / Math.max(1, o.floors) > 400 ? 2 : 1, high };
}
/** Width and depth of the core box. @param {{ lifts: number, stairs: number }} n @param {boolean} slim one row (low buildings, small plates) */
export function coreSize(n, slim) {
  if (slim) return { w: n.stairs * STAIR_W + Math.max(1, n.lifts) * LIFT + 1.2, h: ROW };
  const top = STAIR_W + Math.ceil((n.lifts - 1) / 2) * LIFT, bot = (n.stairs > 1 ? STAIR_W : 0) + (1 + Math.floor((n.lifts - 1) / 2)) * LIFT + 2;
  return { w: Math.max(top, bot), h: 2 * ROW + LOBBY };
}
/** Best place for a core box deep inside the plate. depth = distance from the box to the outline. @param {XY[]} ring @param {number} w @param {number} h @param {XY[]} sides main sides */
export function placeCentral(ring, w, h, sides) {
  const es = sidesOf(sides).sort((a, b) => b.L - a.L).slice(0, 4), p0 = deepest(ring).p;
  let best = /** @type {{ c: XY, u: XY, depth: number, v: number }|null} */ (null);
  const at = (/** @type {XY} */ c, /** @type {XY} */ u) => { const b = box(c, u, w, h); return Math.min(...b.map((q, i) => Math.min(depthIn(ring, q), depthIn(ring, [(q[0] + b[(i + 1) % 4][0]) / 2, (q[1] + b[(i + 1) % 4][1]) / 2])))); };
  es.forEach((e, k) => [e.u, e.n].forEach((u, o) => {
    let c = p0, d = at(c, u);
    for (const st of [3, 1.5, 0.7, 0.3]) for (let it = 0, go = true; go && it < 6; it++) {
      go = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = /** @type {XY} */ ([c[0] + dx * st, c[1] + dy * st]), v = at(q, u); if (v > d + 1e-3) { d = v; c = q; go = true; } }
    }
    const v = d - 0.15 * k - 0.1 * o;
    if (!best || v > best.v) best = { c, u, depth: d, v };
  }));
  return best;
}
/** Inner parts of the core in world coordinates. @param {Core} k @returns {{ k: 'stair'|'lift'|'lobby'|'shaft', poly: XY[] }[]} */
export function coreParts(k) {
  const f = frameOf({ a: k.ring[0], u: k.u, n: [-k.u[1], k.u[0]] }), out = /** @type {{ k: 'stair'|'lift'|'lobby'|'shaft', poly: XY[] }[]} */ ([]);
  const add = (/** @type {any} */ kind, /** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => { if (x1 - x0 > 0.3 && y1 - y0 > 0.3) out.push({ k: kind, poly: /** @type {XY[]} */ ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]).map(f.from) }); };
  const row = (/** @type {string[]} */ items, /** @type {number} */ y0, /** @type {number} */ y1) => {
    const need = (/** @type {string} */ i) => (i === 'stair' ? STAIR_W : i === 'lift' ? LIFT : 1.2), sum = items.reduce((s, i) => s + need(i), 0), s = k.w / Math.max(sum, 0.1); let x = 0;
    for (const i of items) { const d = need(i) * s; add(i, x, y0, x + d, y1); x += d; }
  };
  const L = k.lifts;
  if (k.h < 5) row([...(L ? ['stair', ...Array(L).fill('lift'), 'shaft'] : ['stair', 'shaft']), ...(k.stairs > 1 ? ['stair'] : [])], 0, k.h);
  else {
    const rd = (k.h - LOBBY) / 2, a = Math.ceil((L - 1) / 2);
    row(['stair', ...Array(Math.max(0, a)).fill('lift')], 0, rd);
    add('lobby', 0, rd, k.w, rd + LOBBY);
    row([...Array(Math.max(0, L - a)).fill('lift'), 'shaft', ...(k.stairs > 1 ? ['stair'] : [])], rd + LOBBY, k.h);
  }
  return out;
}
/** @param {XY} c @param {XY} u @param {number} w @param {number} h @param {number} depth @param {boolean} central @param {{ lifts: number, stairs: number }} n @returns {Core} */
export const makeCore = (c, u, w, h, depth, central, n) => ({ ring: box(c, u, w, h), c, u, w, h, depth, central, lifts: n.lifts, stairs: n.stairs });
export const coreArea = (/** @type {Core} */ k) => ringA(k.ring);
