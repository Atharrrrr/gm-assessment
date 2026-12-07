// @ts-check
// FEAT-32: the outline of design A. It follows the buildable area of any plot shape (triangle, trapezoid, L): straight walls, sharp
// corners cut back to a usable face, and an open court when the plate is too deep for daylight. Every result lies inside its input.
import { clip } from '../geo/clip.js';
import { multiArea, signedArea } from '../geo/polygon.js';
import { open6 } from './shared.js';
import { cleanRing, deepest, depthIn, inset, isConvex, ringA, sidesOf, angleAt } from '../layout/plate.js';

/** @typedef {[number, number]} XY @typedef {import('../types').MultiPoly} MultiPoly */
const FACE = 5, SHARP = 1.3, R = 3; // A: a corner under 75° is cut to a 5 m wall, so it is a room and not a dead point

/** Replace the arcs that erosion leaves at inside corners, and cut sharp outside corners. @param {XY[]} r0 @returns {XY[]} */
function straighten(r0) {
  let r = cleanRing(r0);
  if (r.length < 3) return [];
  // runs of short sides = arcs. An inside arc becomes the meeting point of the walls beside it; an outside arc becomes one straight cut.
  const s = sidesOf(r), n = r.length, main = s.map((e) => e.L >= 1.6), k0 = main.indexOf(true);
  if (k0 >= 0 && main.includes(false)) {
    /** @type {XY[]} */ const out = [];
    for (let j = 0; j < n;) {
      const i = (k0 + j) % n; let m = j + 1; while (m < n && !main[(k0 + m) % n]) m++;
      const e = s[i], f = s[(k0 + m) % n];
      if (m === j + 1) out.push(e.b);
      else {
        const c = e.u[0] * f.u[1] - e.u[1] * f.u[0], t = Math.abs(c) > 0.05 ? ((f.a[0] - e.b[0]) * f.u[1] - (f.a[1] - e.b[1]) * f.u[0]) / c : -1;
        if (c < -0.05 && t > 0 && t < 30) out.push([e.b[0] + t * e.u[0], e.b[1] + t * e.u[1]]); else out.push(e.b, f.a);
      }
      j = m;
    }
    r = cleanRing(out);
  }
  if (r.length < 3) return [];
  const q = sidesOf(r);
  return cleanRing(q.flatMap((e, j) => {
    const th = angleAt(q, j), p = q[(j + q.length - 1) % q.length];
    if (th >= SHARP || th <= 0) return [e.a];
    const t = Math.min(FACE / 2 / Math.sin(th / 2), 0.4 * e.L, 0.4 * p.L);
    return [/** @type {XY} */ ([e.a[0] - t * p.u[0], e.a[1] - t * p.u[1]]), /** @type {XY} */ ([e.a[0] + t * e.u[0], e.a[1] + t * e.u[1]])];
  }));
}
/** Area that a 6 m opening takes from the corners alone. @param {XY[]} r */
const cornerLoss = (r) => { const s = sidesOf(r); return s.reduce((sum, _, j) => { const th = angleAt(s, j); return th > 0.15 && th < Math.PI ? sum + R * R * (1 / Math.tan(th / 2) - (Math.PI - th) / 2) : sum; }, 0); };

/** Buildable plate: no part under about 6 m wide, straight walls, no sharp points. @param {MultiPoly} mp @returns {MultiPoly} */
export function squareUp(mp) {
  const inside = (/** @type {XY} */ v) => mp.some((p) => depthIn(/** @type {XY[]} */ (p[0]), v) > -0.0009); // straighten() only moves walls inward, so corners and mid-points are enough
  const ok = (/** @type {MultiPoly} */ q) => q.length > 0 && q.every((p) => p[0].length >= 3) && mp.every((p) => p.length === 1) && q.every((p) => p[0].every((v, i, r) => { const z = r[(i + 1) % r.length]; return inside(v) && inside([(v[0] + z[0]) / 2, (v[1] + z[1]) / 2]); }));
  const direct = /** @type {MultiPoly} */ (mp.map((p) => [straighten(/** @type {XY[]} */ (p[0]))]));
  if (mp.length === 1 && direct[0][0].length >= 3 && isConvex(/** @type {XY[]} */ (direct[0][0])) && deepest(/** @type {XY[]} */ (direct[0][0])).d >= 3 && ok(direct)) return direct;
  const o = open6(mp), clean = mp.map((p) => cleanRing(/** @type {XY[]} */ (p[0])));
  // only the corners went: keep them. A neck or a strip went: use the opened shape.
  if (o.length === mp.length && multiArea(mp) - multiArea(o) < clean.reduce((s, r) => s + cornerLoss(r), 0) + 12 && ok(direct)) return direct;
  const viaOpen = /** @type {MultiPoly} */ (o.map((p) => [straighten(/** @type {XY[]} */ (p[0]))]));
  return ok(viaOpen) ? viaOpen : o;
}

/** Pull the straight walls in where they cut across an inside corner of the legal area. Corners that two parts of that area share are not
 * on its edge (the flat and the sloped part meet there). @param {MultiPoly} mp @param {MultiPoly} legal @returns {MultiPoly} */
export function keepInside(mp, legal) {
  const depth = (/** @type {MultiPoly[number]} */ p, /** @type {number[]} */ v) => depthIn(/** @type {XY[]} */ (p[0]), /** @type {XY} */ (v));
  const edge = legal.flatMap((l) => l[0].filter((v) => !legal.some((o) => o !== l && depth(o, v) > -0.002)));
  const d = Math.max(0, ...mp.flatMap((p) => edge.map((v) => depth(p, v))));
  if (d <= 0.0009 || d > 3) return mp; // shortcut: over 3 m is a spike that clipping left in the legal area. The checker still measures every wall.
  return clip('intersection', mp, mp.map((p) => { // every wall moves d inward; the corners stay sharp
    const q = sidesOf(/** @type {XY[]} */ (p[0]));
    return [q.map((e, j) => { const o = q[(j + q.length - 1) % q.length].n, k = d / (1 + o[0] * e.n[0] + o[1] * e.n[1]); return /** @type {XY} */ ([e.a[0] + k * (o[0] + e.n[0]), e.a[1] + k * (o[1] + e.n[1])]); })];
  }));
}

/** A plate with an open court at the back (a U), so no room is far from daylight. null when the plate is not deep enough.
 * @param {MultiPoly} mp one convex plate @param {number} wing depth of the wings (m) @param {XY} back direction away from the road @returns {MultiPoly|null} */
export function court(mp, wing, back) {
  if (mp.length !== 1) return null;
  const r = cleanRing(/** @type {XY[]} */ (mp[0][0]));
  if (r.length < 3 || !isConvex(r)) return null;
  const q = inset(r, wing, true)[0]?.[0];
  if (!q || deepest(/** @type {XY[]} */ (q)).d < 5 || ringA(/** @type {XY[]} */ (q)) < 140) return null;
  const hole = hull([...q, ...q.map((p) => /** @type {XY} */ ([p[0] + back[0] * 400, p[1] + back[1] * 400]))]);
  const u = clip('difference', mp, [[hole]]);
  return u.length === 1 && multiArea(u) > 0.35 * multiArea(mp) ? u : null;
}
/** Convex hull, CCW. @param {XY[]} pts @returns {XY[]} */
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = (/** @type {XY[]} */ list) => { const o = /** @type {XY[]} */ ([]); for (const z of list) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (z[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (z[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(z); } o.pop(); return o; };
  const h = [...chain(p), ...chain(p.slice().reverse())];
  return signedArea(h) < 0 ? h.reverse() : h;
}
