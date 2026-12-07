// @ts-check
// FEAT-29/33: unit sizes, the unit sequence for a mix, and the inside of one unit. A = assumption (design practice, no legal source read).
import { half, ringA } from './plate.js';

/** @typedef {[number, number]} XY */
/** A: area of one unit in m². */
export const AREA = /** @type {Record<string, number>} */ ({ studio: 28, one: 38, two: 62, suite: 120, room: 34, ksuite: 60, shop: 80 });
/** A: smallest width of a unit along the façade (m). */
export const MIN_W = /** @type {Record<string, number>} */ ({ studio: 3.1, one: 3.9, two: 5.8, suite: 5, room: 3.2, ksuite: 5, shop: 4 });

/** Unit types, mixed in the ratio of the unit mix (largest deficit first). @param {string} type @param {Record<string, number>} mix @param {number} n */
export function seqOf(type, mix, n) {
  if (type !== 'condo' && type !== 'mixed') return Array(n).fill(type === 'office' ? 'suite' : type === 'retail' ? 'shop' : 'room');
  const out = [], cnt = /** @type {Record<string, number>} */ ({ studio: 0, one: 0, two: 0 }), m = /** @type {Record<string, number>} */ (mix || {});
  if (!(m.studio > 0 || m.one > 0 || m.two > 0)) return Array(n).fill('one'); // all-zero mix
  for (let i = 0; i < n; i++) {
    const k = Object.keys(cnt).sort((a, b) => ((m[b] || 0) * (i + 1) / 100 - cnt[b]) - ((m[a] || 0) * (i + 1) / 100 - cnt[a]))[0];
    cnt[k]++; out.push(k);
  }
  return out;
}

/** Inside of one unit, in the side frame (x along the façade, y from the façade to the corridor). Wet rooms and the door sit on the corridor side; living and sleeping rooms sit on the façade.
 * @param {XY[]} poly @param {string} ref @param {boolean} [flip] mirror it, so wet rooms of neighbours stand back to back @returns {{ k: string, poly: XY[] }[]} */
export function interior(poly, ref, flip = false) {
  let x0 = Infinity, x1 = -Infinity, D = 0;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); D = Math.max(D, y); }
  const W = x1 - x0, out = /** @type {{ k: string, poly: XY[] }[]} */ ([]);
  if (W < 2.6 || D < 4) return out;
  // the corridor wall can slant: the wet zone starts 2.5 m below its lowest corner that still leaves a 3 m room in front
  const back = Math.max(3, D - (D > 7 ? 2.7 : 2.3)), cut = (/** @type {XY[]} */ p, /** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c, /** @type {number} */ d) => half(half(half(half(p, 1, 0, a), -1, 0, -b), 0, 1, c), 0, -1, -d);
  const X = (/** @type {number} */ f) => (flip ? x1 - f : x0 + f), add = (/** @type {string} */ k, /** @type {number} */ f0, /** @type {number} */ f1, /** @type {number} */ y0, /** @type {number} */ y1) => {
    const a = Math.min(X(f0), X(f1)), b = Math.max(X(f0), X(f1)), p = cut(poly, a, b, y0, y1);
    if (ringA(p) > 1.2) out.push({ k, poly: p });
  };
  if (ref === 'room') { const bw = Math.min(2.2, W * 0.58); add('bath', 0, bw, back, D); add('entry', bw, W, back, D); add('sleep', 0, W, 0, back); }
  else if (ref === 'ksuite') { const bw = Math.min(2.6, W * 0.45); add('bath', 0, bw, back, D); add('entry', bw, W, back, D); add('sleep', 0, W * 0.52, 0, back); add('living', W * 0.52, W, 0, back); }
  else if (ref === 'studio') { const bw = Math.min(2, W * 0.5); add('bath', 0, bw, back, D); add('kitchen', bw, W, back, D); add('sleep', 0, W, 0, back); }
  else if (ref === 'one') {
    const bw = Math.min(2.1, W * 0.45); add('bath', 0, bw, back, D); add('kitchen', bw, W, back, D);
    if (W >= 4.7) { add('bed', 0, W * 0.5, 0, back); add('living', W * 0.5, W, 0, back); } else { add('bed', 0, W, 0, Math.min(3.1, back * 0.55)); add('living', 0, W, Math.min(3.1, back * 0.55), back); }
  } else if (ref === 'two') {
    const b = Math.min(3.1, W * 0.34), bw = Math.min(2, W * 0.25);
    add('bath', 0, bw, back, D); add('kitchen', bw, W - bw, back, D); add('bath', W - bw, W, back, D);
    if (W >= 7) { add('bed', 0, b, 0, back); add('living', b, W - b, 0, back); add('bed', W - b, W, 0, back); } else { add('bed', 0, W * 0.48, 0, back); add('living', W * 0.48, W, 0, back); }
  } else if (ref === 'suite') { const m = Math.min(4.5, W * 0.4); if (D > 6) { add('meet', 0, m, D - 3.6, D); add('pantry', m, Math.min(W, m + 3), D - 3.6, D); add('work', Math.min(W, m + 3), W, D - 3.6, D); add('work', 0, W, 0, D - 3.6); } }
  else if (ref === 'shop') { if (D > 5) { add('sales', 0, W, 0, D * 0.78); add('store', 0, W, D * 0.78, D); } }
  return out;
}
/** Inside of a corner unit, in world coordinates. The door end is at `door`, the corner at `tip`. `ax` (corners of about 60 to 125 degrees) gives the two façade directions: the walls then run along the façades. The first part fills the unit; the others lie on top of it.
 * @param {XY[]} poly @param {XY} tip @param {XY} door @param {string} ref @param {{ v: XY, u: XY, w: XY, f: number, g: number }} [ax] f: length of each façade; g: the same for the inner corner */
export function cornerInterior(poly, tip, door, ref, ax) {
  const out = /** @type {{ k: string, poly: XY[] }[]} */ ([]), add = (/** @type {string} */ k, /** @type {XY[]} */ p) => { if (ringA(p) > 1.5) out.push({ k, poly: p }); };
  if (ref === 'suite' || ref === 'shop') { add(ref === 'suite' ? 'work' : 'sales', poly); return out; }
  if (ax) { // s along one façade, t along the other, both from the corner
    const d = ax.u[0] * ax.w[1] - ax.u[1] * ax.w[0], S = [ax.w[1] / d, -ax.w[0] / d], T = [-ax.u[1] / d, ax.u[0] / d], s0 = S[0] * ax.v[0] + S[1] * ax.v[1], t0 = T[0] * ax.v[0] + T[1] * ax.v[1], f = Math.min(ax.f, ax.g);
    const cut = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c, /** @type {number} */ e) => half(half(half(half(poly, S[0], S[1], s0 + a), -S[0], -S[1], -(s0 + b)), T[0], T[1], t0 + c), -T[0], -T[1], -(t0 + e));
    const B = 99, en = Math.min(2.6, f * 0.36), bt = Math.min(2.3, f * 0.3);
    if (f > 4) {
      add('living', poly); add('kitchen', cut(f - en, B, f - en, B)); add('bath', cut(f - en - bt, f - en, f - en, B));
      add('bed', cut(-B, f - en - bt, f * 0.5, B)); if (ref === 'two' || ref === 'ksuite') add('bed', cut(f * 0.5, B, -B, Math.min(f * 0.42, f - en - 0.8)));
      return out;
    }
  }
  const dx = tip[0] - door[0], dy = tip[1] - door[1], L = Math.hypot(dx, dy) || 1, u = [dx / L, dy / L], n = [-u[1], u[0]], c0 = u[0] * door[0] + u[1] * door[1], m = n[0] * door[0] + n[1] * door[1];
  if (L < 5) return out;
  const b = half(poly, -u[0], -u[1], -(c0 + 2.6)), f = half(poly, u[0], u[1], c0 + 2.6), far = c0 + 2.6 + (L - 2.6) * 0.42;
  add('bath', half(b, n[0], n[1], m)); add('kitchen', half(b, -n[0], -n[1], -m));
  if (ref === 'studio' || ref === 'room') { add('sleep', f); return out; }
  add('living', f); // the living room takes the view at the point; the bedrooms stand on both sides of the way to it
  const bed = half(f, -u[0], -u[1], -Math.min(far, c0 + 2.6 + 4.2)); add('bed', half(bed, n[0], n[1], m + 0.6)); if (ref === 'two' || ref === 'ksuite') add('bed', half(bed, -n[0], -n[1], -(m - 0.6)));
  return out;
}
