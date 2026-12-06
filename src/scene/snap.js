// @ts-check
// FEAT-01 / FEAT-03: place the starting plot next to the nearest road instead of on top of it.
// The maths is pure (segments in local metres) so tests can run it; `snapToRoad` reads the rendered map roads.
import { makeProjection } from '../engine/geo/project.js';

/** @typedef {[number, number]} XY */
/** @typedef {[XY, XY]} Seg */
const SKIP = new Set(['rail', 'transit', 'ferry', 'aerialway', 'path', 'pier']); // OpenMapTiles transportation classes that are not roads for cars
const cross = (/** @type {XY} */ o, /** @type {XY} */ a, /** @type {XY} */ b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segX = (/** @type {XY} */ a, /** @type {XY} */ b, /** @type {XY} */ c, /** @type {XY} */ d) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
function inside(/** @type {XY} */ p, /** @type {XY[]} */ poly) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < (poly[j][0] - poly[i][0]) * (p[1] - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) r = !r;
  return r;
}
/** True when a road segment crosses or lies inside the rectangle. @param {Seg} s @param {XY[]} poly */
export function hits(s, poly) {
  if (inside(s[0], poly) || inside(s[1], poly)) return true;
  return poly.some((p, i) => segX(s[0], s[1], p, poly[(i + 1) % poly.length]));
}

/** Closest point of a segment to the origin. @param {Seg} s */
function closest(s) {
  const dx = s[1][0] - s[0][0], dy = s[1][1] - s[0][1], l2 = dx * dx + dy * dy;
  const u = l2 ? Math.max(0, Math.min(1, -(s[0][0] * dx + s[0][1] * dy) / l2)) : 0;
  const p = /** @type {XY} */ ([s[0][0] + u * dx, s[0][1] + u * dy]);
  return { p, d: Math.hypot(p[0], p[1]), dir: /** @type {XY} */ (l2 ? [dx / Math.sqrt(l2), dy / Math.sqrt(l2)] : [1, 0]) };
}

/**
 * A rectangle with its long side parallel to the nearest road segment, on the side of the origin, set back from the road centreline.
 * @param {Seg[]} segments road segments in local metres about the centre point
 * @param {{ widthM?: number, depthM?: number, setbackM?: number, searchM?: number, step?: number, tries?: number }} [o]
 * @returns {{ ring: XY[], roadEdge: number, clear: boolean }|null} ring is counter-clockwise; side 0 faces the road. null when no road is near.
 */
export function snapRect(segments, { widthM = 60, depthM = 40, setbackM = 15, searchM = 100, step = 5, tries = 3 } = {}) {
  let best = /** @type {{ p: XY, d: number, dir: XY }|null} */ (null);
  for (const s of segments) { const c = closest(s); if (c.d <= searchM && (!best || c.d < best.d)) best = c; }
  if (!best) return null;
  let n = /** @type {XY} */ (best.d > 1e-6 ? [-best.p[0] / best.d, -best.p[1] / best.d] : [-best.dir[1], best.dir[0]]); // from the road towards the centre point
  let u = best.dir;
  if (u[0] * n[1] - u[1] * n[0] < 0) u = [-u[0], -u[1]]; // keep the ring counter-clockwise
  let ring = /** @type {XY[]} */ ([]), clear = false;
  for (let k = 0; k <= tries && !clear; k++) {
    const off = setbackM + k * step, a = /** @type {XY} */ ([best.p[0] + n[0] * off - u[0] * widthM / 2, best.p[1] + n[1] * off - u[1] * widthM / 2]);
    ring = [a, [a[0] + u[0] * widthM, a[1] + u[1] * widthM], [a[0] + u[0] * widthM + n[0] * depthM, a[1] + u[1] * widthM + n[1] * depthM], [a[0] + n[0] * depthM, a[1] + n[1] * depthM]];
    clear = !segments.some((s) => hits(s, ring));
  }
  return { ring, roadEdge: 0, clear };
}

const idle = (/** @type {any} */ map) => (map.loaded() ? Promise.resolve() : new Promise((r) => { map.once('idle', r); setTimeout(r, 6000); }));

/** Read the rendered map roads near a point and snap a plot to the nearest one. Returns null when the map shows no road there.
 * @param {any} map a MapLibre map @param {import('../engine/types').LngLat} centre @param {{ widthM?: number, depthM?: number }} [o] */
export async function snapToRoad(map, centre, o) {
  await idle(map);
  const { toXY, toLngLat } = makeProjection(centre), c = map.project(centre), e = map.project(toLngLat([100, 0])), r = Math.abs(e.x - c.x) || 100;
  /** @type {any[]} */ const feats = map.queryRenderedFeatures([[c.x - r, c.y - r], [c.x + r, c.y + r]]);
  /** @type {Seg[]} */ const segs = [];
  for (const f of feats) {
    if (f.sourceLayer !== 'transportation' || SKIP.has(f.properties?.class)) continue;
    const g = f.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const line of lines) for (let i = 1; i < line.length; i++) segs.push([toXY(line[i - 1]), toXY(line[i])]);
  }
  const s = snapRect(segs, o);
  if (!s) return null;
  return { plot: s.ring.map((p) => toLngLat(p)), roadEdge: s.roadEdge, clear: s.clear };
}
