// @ts-check
// FEAT-08: floor stack from the envelope solids and the road plane (not from env.slices, which stop at the full-plate FAR line).
import { clip } from '../geo/clip.js';
import { clipByDistance } from '../geo/plane.js';
import { snap } from '../geo/polygon.js';
import { params as P } from '../rules/bkk-2556-y10.js';

/** @typedef {import('../types').MultiPoly} MultiPoly @typedef {import('../types').Envelope} Envelope */
export const MAX_FLOORS = 300;
// shortcut: only one convex ring takes this path; any other plate uses the general clip. Upgrade if concave plates are slow.
/** Keep d >= dMin on one convex ring (Sutherland-Hodgman). It is much faster than the general clip.
 * @param {import('../types').Ring} r @param {{nx:number,ny:number,c:number}} l @param {number} dMin @returns {import('../types').Ring} */
function halfPlane(r, l, dMin) {
  /** @type {import('../types').Ring} */ const out = [];
  const d = (/** @type {import('../types').XY} */ p) => l.nx * p[0] + l.ny * p[1] + l.c - dMin;
  r.forEach((p, i) => {
    const q = r[(i + 1) % r.length], dp = d(p), dq = d(q);
    if (dp >= 0) out.push(p);
    if (dp >= 0 !== dq >= 0) { const t = dp / (dp - dq); out.push(snap([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])); }
  });
  return out;
}
/** @param {import('../types').Ring} r */
const convex = (r) => r.every((a, i) => { const b = r[(i + 1) % r.length], c = r[(i + 2) % r.length]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) >= -1e-9; });

const EPS = 1e-9, SNAP_MARGIN = 0.002; // same 2 mm margin as envelope.js

/** @param {Envelope} env @param {number} groundF2f @param {number} f2f @param {number} parapet */
export function stack(env, groundF2f, f2f, parapet) {
  // The top band of the high regime has no end; the low regime stops below 23 m.
  const bands = env.bands.map((b, i) => ({ z0: b.z0, z1: env.regime === 'high' && i === env.bands.length - 1 ? Infinity : b.z1 }));
  /** @type {Map<number, MultiPoly>} */ const bandRegion = new Map();
  /** @type {Map<string, MultiPoly>} */ const regions = new Map();
  // FEAT-16b: a corner plot has one road plane per road. Every plane applies (the lowest limit wins).
  const limit = env.regime === 'low' ? P.hrHeight : Infinity, planes = env.planes?.length ? env.planes : env.plane ? [env.plane] : [];
  /** Region of one band: the union of its solids (the flat and the sloped part). @param {number} i */
  const band = (i) => {
    let r = bandRegion.get(i);
    if (!r) {
      const ps = env.solids.filter((s) => s.band === i).map((s) => s.poly);
      r = ps.length ? clip('union', ps[0], ...ps.slice(1)) : [];
      bandRegion.set(i, r);
    }
    return r;
  };
  /** @param {MultiPoly} mp */
  const minD = (mp) => Math.min(Infinity, ...planes.flatMap((l) => mp.flatMap((p) => p[0].map((q) => l.nx * q[0] + l.ny * q[1] + l.c))));
  /** One plane: keep the part of the plate with distance >= dMin. @param {MultiPoly} plate @param {NonNullable<Envelope['plane']>} plane @param {number} dMin @returns {MultiPoly} */
  const cut1 = (plate, plane, dMin) => {
    const d1 = Math.min(...plate.flatMap((p) => p[0].map((q) => plane.nx * q[0] + plane.ny * q[1] + plane.c)));
    // shortcut: a plate whose lowest vertex already passes is reused as is (no clip)
    if (!plate.length || d1 >= dMin + 1e-6) return plate;
    if (plate.length === 1 && plate[0].length === 1 && convex(plate[0][0])) { // the common case: one convex ring
      const r = halfPlane(plate[0][0], plane, dMin);
      return r.length >= 3 ? [[r]] : [];
    }
    const r = clipByDistance(plate, plane, dMin);
    // polygon-clipping can fail (empty result) when the plane line meets vertices exactly, for example at 45 degrees. If some vertex
    // is above the limit the empty result is wrong: retry a little higher (the safe side).
    return r.length || Math.max(...plate.flatMap((p) => p[0].map((q) => plane.nx * q[0] + plane.ny * q[1] + plane.c))) <= dMin + 1e-6 ? r : clipByDistance(plate, plane, dMin + 0.0007);
  };
  return {
    /** Floor k: ground floor is groundF2f high, the others f2f (as in the envelope). @param {number} k */
    level(k) { const z0 = k === 0 ? 0 : groundF2f + (k - 1) * f2f; return { index: k, z0, z1: z0 + (k === 0 ? groundF2f : f2f) }; },
    /** False when the floor is above the regime height limit. @param {number} z1 */
    ok: (z1) => z1 < limit,
    /** Band region (intersection of the bands the floor touches). Key is shared by floors with the same bands.
     * @param {number} z0 @param {number} z1 @returns {{ key: string, mp: MultiPoly }} */
    region(z0, z1) {
      const idx = bands.flatMap((b, i) => (b.z0 < z1 - EPS && b.z1 > z0 + EPS ? [i] : []));
      const key = idx.join();
      let mp = regions.get(key);
      if (!mp) {
        mp = band(idx[0] ?? -1);
        for (const i of idx.slice(1)) mp = mp.length ? clip('intersection', mp, band(i)) : mp;
        regions.set(key, mp);
      }
      return { key, mp };
    },
    /** Road plane: keep 2d >= z1 + parapet. Returns the same plate when it already passes (no clip).
     * @param {MultiPoly} plate @param {number} z1 */
    cut(plate, z1) {
      const dMin = (z1 + parapet) / 2 + SNAP_MARGIN;
      return planes.reduce((p, l) => (p.length ? cut1(p, l, dMin) : p), plate);
    },
    /** Highest top level z1 a plate with lowest plane distance d can reach. @param {number} d */
    planeTop: (d) => (planes.length ? 2 * d - parapet - 2 * SNAP_MARGIN : Infinity),
    minD,
  };
}
