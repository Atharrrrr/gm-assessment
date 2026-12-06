// @ts-check
// FEAT-06: plot validation and cleaning. Never throws. Returns an error code instead.
import { makeProjection, centroidLngLat } from './project.js';
import { signedArea, minDistToSegment, segDist } from './polygon.js';

const SIN_COLLINEAR = Math.sin((0.5 * Math.PI) / 180);
const fail = (code, message) => ({ ok: /** @type {const} */ (false), code, message });

// shortcut: a merged short edge moves its end points by up to 0.25 m, upgrade if exact corners matter
// shortcut: self-intersection uses a 1 micrometre touch tolerance and O(n^2) tests, fine for n <= 60
/** Merge each edge shorter than thr into its end point. Edge i runs from pts[i] to pts[i+1].
 * @returns {boolean} true if anything merged */
function mergeShort(pts, src, thr) {
  let any = false;
  for (let again = true; again && pts.length > 2;) {
    again = false;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      if (Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]) < thr) {
        pts[j] = [(pts[i][0] + pts[j][0]) / 2, (pts[i][1] + pts[j][1]) / 2];
        pts.splice(i, 1);
        src.splice(i, 1);
        any = again = true;
        break;
      }
    }
  }
  return any;
}

/** Drop a vertex when its two edges have the same kind and turn by less than 0.5 degrees. */
function mergeCollinear(pts, src, kinds) {
  for (let again = true; again && pts.length > 2;) {
    again = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[(i + pts.length - 1) % pts.length], q = pts[i], r = pts[(i + 1) % pts.length];
      const e = src[(i + pts.length - 1) % pts.length];
      if (kinds?.[e] !== kinds?.[src[i]]) continue;
      if (segDist(q, p, r) >= 0.05) continue; // a small turn on long edges can still move the corner
      const ux = q[0] - p[0], uy = q[1] - p[1], vx = r[0] - q[0], vy = r[1] - q[1];
      const cr = ux * vy - uy * vx, dt = ux * vx + uy * vy;
      if (dt > 0 && Math.abs(cr) < SIN_COLLINEAR * Math.hypot(ux, uy) * Math.hypot(vx, vy)) {
        pts.splice(i, 1);
        src.splice(i, 1);
        again = true;
        break;
      }
    }
  }
}

/** True if any two edges touch or cross, or two neighbour edges fold back on each other. */
function selfIntersects(p) {
  const n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = p[i], b = p[(i + 1) % n], c = p[j], d = p[(j + 1) % n];
    if (j === i + 1 || (i === 0 && j === n - 1)) {
      // neighbours share one point: only a fold-back (a spike) is wrong
      const [s, m, e] = j === i + 1 ? [a, b, d] : [c, a, b];
      const cr = (m[0] - s[0]) * (e[1] - m[1]) - (m[1] - s[1]) * (e[0] - m[0]);
      const dt = (m[0] - s[0]) * (e[0] - m[0]) + (m[1] - s[1]) * (e[1] - m[1]);
      if (dt < 0 && Math.abs(cr) < 1e-9 * Math.hypot(m[0] - s[0], m[1] - s[1]) * Math.hypot(e[0] - m[0], e[1] - m[1])) return true;
    } else if (minDistToSegment([[[c, d]]], a, b) < 1e-6) return true;
  }
  return false;
}

/** `kinds[k]` is an opaque key for input edge k, compared by equality, e.g. 'road:r1' or 'neighbour'.
 * @param {import('../types').LngLat[]} plot @param {string[]} [kinds] */
export function validatePlot(plot, kinds) {
  if (!Array.isArray(plot) || plot.length < 3) return fail('TOO_FEW_VERTICES', 'The plot needs at least 3 corners.');
  if (plot.length > 500) return fail('TOO_MANY_VERTICES', 'The plot has more than 500 corners. Simplify the outline.');
  // A plain loop, because every() skips the holes of a sparse array.
  for (let i = 0; i < plot.length; i++) {
    const p = plot[i];
    if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90) continue;
    return fail('BAD_COORDINATE', 'One corner has a coordinate that is not a valid longitude and latitude.');
  }

  let raw = plot;
  if (raw[0][0] === raw[raw.length - 1][0] && raw[0][1] === raw[raw.length - 1][1]) raw = raw.slice(0, -1);
  const origin = centroidLngLat(raw);
  const proj = makeProjection(origin);
  /** @type {import('../types').Ring} */
  let pts = raw.map(proj.toXY);
  let src = raw.map((_, i) => i);

  mergeShort(pts, src, 0.01);
  const warnings = [];
  if (mergeShort(pts, src, 0.5)) warnings.push({ code: 'SHORT_EDGE', text: 'An edge shorter than 0.5 m was merged with its neighbour.' });
  mergeCollinear(pts, src, kinds);

  if (pts.length < 3) return fail('TOO_FEW_VERTICES', 'The plot needs at least 3 corners after cleaning.');
  if (pts.length > 60) return fail('TOO_MANY_VERTICES', 'The plot has more than 60 corners. Simplify the outline.');
  if (selfIntersects(pts)) return fail('SELF_INTERSECTION', 'The plot outline crosses itself.');

  let area = signedArea(pts);
  if (area < 0) {
    // Reversed edge i is the old edge n-2-i.
    const n = pts.length;
    pts = pts.reverse();
    src = src.map((_, i) => src[(n - 2 - i + n) % n]);
    area = -area;
  }
  if (area < 100) return fail('AREA_TOO_SMALL', 'The plot is smaller than 100 square metres.');
  if (area > 50000) return fail('AREA_TOO_LARGE', 'The plot is larger than 50,000 square metres.');
  return { ok: /** @type {const} */ (true), origin, ring: pts, edgeSrc: src, area, warnings };
}
