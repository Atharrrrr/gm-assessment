// @ts-check
// FEAT-11: pure geometry for the 3D map layer. No three import, no DOM: tests run it in Node.
// Local metres (x east, y north, from the engine projection) become "model metres": the map's Mercator frame divided by
// the metre size at the origin. The layer's model matrix is then translate(origin) x scale(m, -m, m), so heights are real metres
// and the horizontal position matches the GeoJSON plot layers to the millimetre.
import { makeProjection } from '../engine/geo/project.js';

/** @typedef {import('../engine/types').LngLat} LngLat */
/** @typedef {[number, number]} XY */
/** @typedef {{ pos: number[], shade: number[], uv?: number[] }} Tris flat xyz triangles (not indexed), one shade value per vertex; uv (FEAT-30) only when a floor height is given */

// MapLibre's Mercator uses this earth radius. Keep it equal to MapLibre's, so the metre size matches the map.
const R = 6371008.8, RAD = Math.PI / 180, TURN = 2 * Math.PI * R;
/** @param {LngLat} p @returns {XY} Mercator x, y in 0..1 (same as MercatorCoordinate.fromLngLat) */
export const mercator = (p) => [(180 + p[0]) / 360, (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (p[1] * Math.PI) / 360))) / 360];
/** @param {XY} q @returns {LngLat} */
export const unmercator = (q) => [q[0] * 360 - 180, (360 / Math.PI) * Math.atan(Math.exp((180 - q[1] * 360) * RAD)) - 90];
/** Mercator units in one metre at a latitude (same as meterInMercatorCoordinateUnits). */
export const metreUnit = (/** @type {number} */ lat) => 1 / (TURN * Math.cos(lat * RAD));

/** The frame of one site. `m` and `at` build the model matrix. @param {LngLat} origin */
export function makeFrame(origin) {
  const { toLngLat, toXY } = makeProjection(origin), at = mercator(origin), m = metreUnit(origin[1]);
  return {
    at, m,
    /** Local metres to model metres: x east, y north, true to the map. @param {XY} p @returns {XY} */
    toModel: (p) => { const q = mercator(toLngLat(p)); return [(q[0] - at[0]) / m, -(q[1] - at[1]) / m]; },
    /** @param {XY} q @returns {XY} */
    fromModel: (q) => toXY(unmercator([at[0] + q[0] * m, at[1] - q[1] * m])),
  };
}

const cross = (/** @type {XY} */ a, /** @type {XY} */ b, /** @type {XY} */ c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const area2 = (/** @type {XY[]} */ r) => r.reduce((s, p, i) => s + cross([0, 0], p, r[(i + 1) % r.length]), 0);
const same = (/** @type {XY} */ a, /** @type {XY} */ b) => a[0] === b[0] && a[1] === b[1];
/** A ring without a repeated last point. @param {XY[]} r */
export const open = (r) => (r.length > 1 && same(r[0], r[r.length - 1]) ? r.slice(0, -1) : r);

/** Ear clipping: triangle corner indices (flat) of a simple ring. A ring that is not simple still gets a fan, so nothing crashes.
 * shortcut: O(n^2) per ear, fine for plates under 60 corners. @param {XY[]} ring */
export function triangulate(ring) {
  const n = ring.length, out = /** @type {number[]} */ ([]);
  if (n < 3) return out;
  const idx = [...ring.keys()]; if (area2(ring) < 0) idx.reverse();
  while (idx.length > 3) {
    const m = idx.length; let cut = false;
    for (let k = 0; k < m && !cut; k++) {
      const i0 = idx[(k + m - 1) % m], i1 = idx[k], i2 = idx[(k + 1) % m], a = ring[i0], b = ring[i1], c = ring[i2];
      if (cross(a, b, c) <= 1e-9) continue; // reflex or flat corner
      const hit = idx.some((j) => { const p = ring[j]; return j !== i0 && j !== i1 && j !== i2 && !same(p, a) && !same(p, b) && !same(p, c) && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0; });
      if (hit) continue;
      out.push(i0, i1, i2); idx.splice(k, 1); cut = true;
    }
    if (!cut) break; // not simple: fan the rest
  }
  for (let k = 1; k + 1 < idx.length; k++) out.push(idx[0], idx[k], idx[k + 1]);
  return out;
}

const SHADE = { top: 1, ew: 0.8, ns: 0.9 }; // like the SVG view: the top is bright, the two wall directions differ a little
export const TILE_W = 3; // FEAT-30: one window tile is 3 m wide; the texture repeats along the wall in metres
export const TOP_UV = [0.5, 0.02]; // a plain texel (slab) for roofs: the window band never reaches it
/** An extruded ring without a bottom face (the ground hides it). `z1` is one height or one per corner.
 * `fh` (floor-to-floor, metres) adds wall UVs: u = metres along the wall / TILE_W, v = floors above z0.
 * @param {XY[]} ring model metres @param {number} z0 @param {number|number[]} z1 @param {number} [fh] @returns {Tris} */
export function prism(ring, z0, z1, fh) {
  const r = open(ring), n = r.length, pos = /** @type {number[]} */ ([]), shade = /** @type {number[]} */ ([]), uv = fh ? /** @type {number[]} */ ([]) : undefined;
  if (n < 3) return { pos, shade, uv };
  const zt = (/** @type {number} */ i) => (Array.isArray(z1) ? z1[i] ?? 0 : z1);
  const put = (/** @type {XY} */ p, /** @type {number} */ z, /** @type {number} */ s, /** @type {number[]} */ t = TOP_UV) => { pos.push(p[0], p[1], z); shade.push(s); uv?.push(t[0], t[1]); };
  for (const i of triangulate(r)) put(r[i], zt(i), SHADE.top);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = r[i], b = r[j], s = Math.abs(b[0] - a[0]) < Math.abs(b[1] - a[1]) ? SHADE.ew : SHADE.ns;
    const u0 = acc / TILE_W; acc += Math.hypot(b[0] - a[0], b[1] - a[1]); const u1 = acc / TILE_W, v = (/** @type {number} */ z) => (fh ? (z - z0) / fh : 0);
    if (zt(i) - z0 < 1e-6 && zt(j) - z0 < 1e-6) continue; // no wall where both corners are at the bottom
    put(a, z0, s, [u0, 0]); put(b, z0, s, [u1, 0]); put(b, zt(j), s, [u1, v(zt(j))]);
    put(a, z0, s, [u0, 0]); put(b, zt(j), s, [u1, v(zt(j))]); put(a, zt(i), s, [u0, v(zt(i))]);
  }
  return { pos, shade, uv };
}

/** Line segments (flat xyz pairs) round a ring at one height, or at one height per corner. @param {XY[]} ring @param {number|number[]} z */
export function outline(ring, z) {
  const r = open(ring), n = r.length, out = /** @type {number[]} */ ([]);
  if (n < 3) return out;
  const zt = (/** @type {number} */ i) => (Array.isArray(z) ? z[i] ?? 0 : z);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push(r[i][0], r[i][1], zt(i), r[j][0], r[j][1], zt(j)); }
  return out;
}

/** The legal envelope from the view model: translucent volume, its edges, and the FAR line (or null).
 * Same numbers as the SVG view: `c.env.poly` and one height per corner in `c.env.z`.
 * @param {{ env: { poly: XY[], z: number[], farZ: number|null, blocked: string|null } }|null} c @param {ReturnType<typeof makeFrame>} f */
export function envelopeMesh(c, f) {
  if (!c || c.env.blocked || open(c.env.poly).length < 3) return null;
  const ring = open(c.env.poly).map(f.toModel), z = ring.map((_, i) => Math.max(0, c.env.z[i] ?? 0));
  const edges = [...outline(ring, 0), ...outline(ring, z)];
  ring.forEach((p, i) => { if (z[i] > 0) edges.push(p[0], p[1], 0, p[0], p[1], z[i]); });
  return { tris: prism(ring, 0, z), edges, far: c.env.farZ != null && c.env.farZ > 0 ? outline(ring, c.env.farZ) : [] };
}

/** The floors of one design: one merged mesh, plus a line at every floor level. Floors below ground are not drawn.
 * @param {{ rows: { poly: XY[], polys?: XY[][], z0: number, z1: number, floors: number }[] }|null} opt @param {ReturnType<typeof makeFrame>} f */
export function designMesh(opt, f) {
  if (!opt) return null;
  const tris = /** @type {Tris} */ ({ pos: [], shade: [], uv: [] }), lines = /** @type {number[]} */ ([]);
  for (const r of opt.rows) for (const poly of r.polys?.length ? r.polys : [r.poly]) { // FEAT-17: r.polys holds several masses (twin towers)
    if (open(poly).length < 3 || !(r.z1 > 0)) continue;
    const ring = open(poly).map(f.toModel), z0 = Math.max(0, r.z0), k = Math.max(1, r.floors);
    const t = prism(ring, z0, r.z1, (r.z1 - z0) / k); // push in a loop: spreading a big array into push() can overflow the call stack
    for (const v of t.pos) tris.pos.push(v);
    for (const v of t.shade) tris.shade.push(v);
    for (const v of t.uv ?? []) tris.uv?.push(v);
    for (let i = 0; i <= k; i++) for (const v of outline(ring, z0 + ((r.z1 - z0) * i) / k)) lines.push(v);
  }
  return tris.pos.length ? { tris, lines } : null;
}

export const triCount = (/** @type {{ pos: number[] }|null|undefined} */ t) => (t ? t.pos.length / 9 : 0);

// FEAT-30: building appearance. Pure helpers shared by the 3D layer, the SVG sketch and the panel. Looks only: no area or check uses them.
/** Per material: opacity, and the window colour (a mid-dark tone: the texture multiplies the wall colour, the SVG mixes it in). */
export const PRESETS = {
  concrete: { opacity: 1, win: '#4a5d6e' }, glass: { opacity: 0.85, win: '#6f9bb8' }, brick: { opacity: 1, win: '#3f4f5e' },
  metal: { opacity: 1, win: '#405a6c' }, stone: { opacity: 1, win: '#485766' },
};
export const MATERIALS = /** @type {(keyof typeof PRESETS)[]} */ (Object.keys(PRESETS));
export const DEFAULT_WINDOW = 40, WINDOW_MIN = 10, WINDOW_MAX = 80;
/** Six wall colours. Each has at least 3:1 contrast against the light map (#FAF9F6) and the dark map (#1E242B). */
export const PALETTE = ['#B5654B', '#7D8790', '#A8782F', '#4F8A63', '#6B7F9E', '#9A6A8C'];
/** The design colours (light theme). The layer and the sketch use the live theme colour instead. */
export const DESIGN_HEX = { A: '#5C9EAD', B: '#B5654B', C: '#7A6AA8' };
const HEX = /^#[0-9a-f]{6}$/i;
/** The default look of one design. @param {'A'|'B'|'C'} k @returns {import('../engine/p3').Facade} */
export const defaultFacade = (k) => ({ material: 'concrete', colour: DESIGN_HEX[k], windowPct: DEFAULT_WINDOW });
/** The look to draw: stored values over defaults. A missing or bad value falls back, so a bad URL or old state never breaks the scene.
 * @param {any} state the `facade` key of the state @param {string} key design key @param {string} designColour the design colour in the current theme
 * @returns {{ material: keyof typeof PRESETS, colour: string, windowPct: number }} */
export function resolveFacade(state, key, designColour) {
  const f = state?.[key] ?? {}, pct = Number(f.windowPct);
  return {
    material: MATERIALS.includes(f.material) ? f.material : 'concrete',
    colour: typeof f.colour === 'string' && HEX.test(f.colour) ? f.colour : designColour,
    windowPct: Number.isFinite(pct) ? Math.min(WINDOW_MAX, Math.max(WINDOW_MIN, Math.round(pct))) : DEFAULT_WINDOW,
  };
}
/** The look after a change (or after a reset when `patch` is null: the key goes away, so the design default returns). @param {any} state @param {string} key @param {any} patch */
export function mergeFacade(state, key, patch) {
  const { [key]: _drop, ...rest } = state ?? {};
  return patch ? { ...rest, [key]: { ...(state?.[key] ?? {}), ...patch } } : rest;
}
/** Cache key of a window texture: it depends on the material and the window share only (floor height is in the UVs). @param {{ material: string, windowPct: number }} f */
export const textureKey = (f) => `${f.material}:${f.windowPct}`;
/** Window bands of one row, as [low, high] heights: one centred band per floor, `pct` % of the floor height.
 * @param {number} z0 @param {number} z1 @param {number} floors @param {number} pct @returns {[number, number][]} */
export function windowBands(z0, z1, floors, pct) {
  const k = Math.max(1, Math.round(floors)), fh = (z1 - z0) / k, h = (fh * pct) / 100, out = /** @type {[number, number][]} */ ([]);
  if (!(fh > 0)) return out;
  for (let i = 0; i < k; i++) { const lo = z0 + i * fh + (fh - h) / 2; out.push([lo, lo + h]); }
  return out;
}
