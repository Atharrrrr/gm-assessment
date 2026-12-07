// @ts-check
// FEAT-30/36: user edits applied after generation. Each edit keeps the floor whole: rooms share walls, so a change to one room changes its neighbour.
import { clip } from '../geo/clip.js';
import { multiArea } from '../geo/polygon.js';
import { half, ringA, cleanRing, frameOf } from './plate.js';
import { xAtArea } from './geom.js';
import { interior, AREA } from './units.js';
import { scoreOf } from './floor.js';

/** A: corridor width the layout draws (m). */
export const CORR_M = 1.8;
/** @typedef {[number, number]} XY */
/** @typedef {import('../p3.d.ts').Room} Room */
/** @typedef {import('../p3.d.ts').Edit} Edit */
/** @typedef {import('../p3.d.ts').SpaceReq} SpaceReq */
/** @typedef {import('../types').MultiPoly} MP */
/** Smallest room a wall move or a split can leave (m², m). A: below 2.4 m wide a room is not usable. */
export const MIN_ROOM = { area: 6, w: 2.4 };
const LIVE = ['unit', 'space', 'free', 'service', 'lobby'];
const UNIT_REFS = ['studio', 'one', 'two', 'room', 'ksuite', 'suite', 'shop'];
const frame = (/** @type {Room} */ r) => { const [ax, ay, ux, uy] = /** @type {number[]} */ (r.fr); return frameOf({ a: [ax, ay], u: [ux, uy], n: [-uy, ux] }); };
const sameSide = (/** @type {Room} */ a, /** @type {Room} */ b) => !!(a.fr && b.fr && a.x && b.x) && a.fr.every((v, i) => Math.abs(v - /** @type {number[]} */ (b.fr)[i]) < 1e-6);
/** Two rooms on one façade stretch that share a wall: [left, right], or null. @param {Room} a @param {Room} b */
export function pairOf(a, b) {
  if (!sameSide(a, b)) return null;
  const ax = /** @type {number[]} */ (a.x), bx = /** @type {number[]} */ (b.x);
  return Math.abs(ax[1] - bx[0]) < 0.02 ? [a, b] : Math.abs(bx[1] - ax[0]) < 0.02 ? [b, a] : null;
}
/** Length of wall two rooms share (m). @param {Room} a @param {Room} b */
export function sharedWall(a, b) {
  let len = 0;
  a.poly.forEach((p, i) => {
    const q = a.poly[(i + 1) % a.poly.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.2) return;
    const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    b.poly.forEach((r, j) => {
      const s = b.poly[(j + 1) % b.poly.length], off = (/** @type {number[]} */ z) => Math.abs(-(z[0] - p[0]) * u[1] + (z[1] - p[1]) * u[0]), at = (/** @type {number[]} */ z) => (z[0] - p[0]) * u[0] + (z[1] - p[1]) * u[1];
      if (off(r) > 0.06 || off(s) > 0.06) return;
      len += Math.max(0, Math.min(L, Math.max(at(r), at(s))) - Math.max(0, Math.min(at(r), at(s))));
    });
  });
  return len;
}
/** Rooms next to this one that it can merge with. @param {Room[]} rooms @param {Room} r */
export const mergeable = (rooms, r) => (LIVE.includes(r.kind) ? rooms.filter((o) => o !== r && LIVE.includes(o.kind) && sharedWall(r, o) >= 1) : []);
/** The inside of a unit again, after its shape or type changed. @param {Room} r @returns {Room} */
function redo(r) {
  const o = { ...r }; delete o.parts; delete o.door;
  if (!o.fr || !o.x) return { ...o, ...(r.door ? { door: r.door } : {}), ...(r.kind === 'unit' && r.parts && r.ref !== 'suite' && r.ref !== 'shop' ? { parts: r.parts } : {}) };
  const f = frame(o), q = o.poly.map(f.to), xm = (o.x[0] + o.x[1]) / 2;
  let y = -Infinity; q.forEach((p, i) => { const z = q[(i + 1) % q.length]; if ((p[0] - xm) * (z[0] - xm) <= 0 && Math.abs(p[0] - z[0]) > 1e-9) y = Math.max(y, p[1] + (z[1] - p[1]) * (xm - p[0]) / (z[0] - p[0])); });
  if (Number.isFinite(y)) { const p = f.from([xm, y]); o.door = [p[0], p[1], o.fr[2], o.fr[3]]; }
  if (o.kind === 'unit' && o.ref) o.parts = interior(q, o.ref).map((z) => ({ k: z.k, poly: z.poly.map(f.from) }));
  return o;
}
const nearType = (/** @type {string|undefined} */ ref, /** @type {number} */ area) => {
  const fam = ref === 'room' || ref === 'ksuite' ? ['room', 'ksuite'] : ['studio', 'one', 'two'].includes(ref ?? '') ? ['studio', 'one', 'two'] : [ref ?? 'one'];
  return fam.reduce((b, k) => (Math.abs(Math.log((AREA[k] ?? 40) / area)) < Math.abs(Math.log((AREA[b] ?? 40) / area)) ? k : b), fam[0]);
};
const union = (/** @type {Room} */ a, /** @type {Room} */ b) => { const u = clip('union', [[a.poly]], [[b.poly]]); return u.length ? cleanRing(u.reduce((m, p) => (ringA(p[0]) > ringA(m[0]) ? p : m))[0]) : []; };

/**
 * Apply edits in order. A rejected edit changes nothing; its code is in `rejected` (code = end of the text key pe.err.<code>).
 * @param {import('../p3.d.ts').FloorLayout} L @param {MP} plate @param {Edit[]} edits @param {SpaceReq[]} specs
 * @returns {import('../p3.d.ts').FloorLayout}
 */
export function applyEdits(L, plate, edits, specs) {
  let rooms = L.rooms.slice(); const bad = /** @type {{ n: number, code: string }[]} */ ([]);
  const swap = (/** @type {Room} */ old, /** @type {Room[]} */ now) => { rooms = rooms.flatMap((r) => (r === old ? now : [r])); };
  edits.forEach((e, n) => {
    const no = (/** @type {string} */ code) => void bad.push({ n, code }), r = rooms.find((x) => x.id === e.id);
    if (!r) return no('gone');
    if (!LIVE.includes(r.kind)) return no('core');
    if (e.op === 'use') return swap(r, [redo({ ...r, kind: e.kind, ref: e.ref, ...(e.name ? { name: e.name } : { name: undefined }) })]);
    if (e.op === 'split') {
      if (!r.fr || !r.x) return no('split');
      const f = frame(r), q = r.poly.map(f.to), xc = xAtArea([[q]], ringA(q) / 2), l = cleanRing(half(q, -1, 0, -xc)), g = cleanRing(half(q, 1, 0, xc));
      if (xc - r.x[0] < MIN_ROOM.w || r.x[1] - xc < MIN_ROOM.w || ringA(l) < MIN_ROOM.area || ringA(g) < MIN_ROOM.area || rooms.some((x) => x.id === r.id + '~')) return no('small');
      const mk = (/** @type {XY[]} */ p, /** @type {string} */ id, /** @type {[number, number]} */ x) => { const a = ringA(p); return redo({ ...r, id, poly: p.map(f.from), area: a, x, ...(r.kind === 'unit' && UNIT_REFS.includes(r.ref ?? '') ? { ref: nearType(r.ref, a) } : {}) }); };
      return swap(r, [mk(l, r.id, [r.x[0], xc]), mk(g, r.id + '~', [xc, r.x[1]])]);
    }
    const o = rooms.find((x) => x.id === e.with);
    if (!o || !LIVE.includes(o.kind)) return no(o ? 'core' : 'gone');
    if (e.op === 'merge') {
      if (sharedWall(r, o) < 1) return no('apart');
      const poly = union(r, o), area = ringA(poly); if (Math.abs(area - r.area - o.area) > 0.03 * area + 0.5) return no('other');
      const pr = pairOf(r, o), m = { ...r, poly, area, daylight: r.daylight || o.daylight, x: pr ? /** @type {[number, number]} */ ([/** @type {any} */ (pr[0].x)[0], /** @type {any} */ (pr[1].x)[1]]) : undefined, fr: pr ? r.fr : undefined, parts: undefined };
      if (m.kind === 'unit' && UNIT_REFS.includes(m.ref ?? '')) m.ref = nearType(m.ref, area);
      rooms = rooms.filter((x) => x !== o); return swap(r, [redo(m)]);
    }
    if (e.op === 'wall') { // move the wall between two neighbours: + makes `id` larger
      const pr = pairOf(r, o); if (!pr) return no('apart');
      const f = frame(r), u = union(pr[0], pr[1]).map(f.to), xl = /** @type {any} */ (pr[0].x)[0], xr = /** @type {any} */ (pr[1].x)[1], xc = /** @type {any} */ (pr[0].x)[1] + (pr[0] === r ? e.by : -e.by);
      if (xc - xl < MIN_ROOM.w || xr - xc < MIN_ROOM.w) return no('small');
      const l = cleanRing(half(u, -1, 0, -xc)), g = cleanRing(half(u, 1, 0, xc));
      if (ringA(l) < MIN_ROOM.area || ringA(g) < MIN_ROOM.area) return no('small');
      swap(pr[0], [redo({ ...pr[0], poly: l.map(f.from), area: ringA(l), x: [xl, xc] })]); swap(pr[1], [redo({ ...pr[1], poly: g.map(f.from), area: ringA(g), x: [xc, xr] })]);
      return;
    }
    if (e.op === 'swap') { // two rooms trade their use
      const a = { kind: r.kind, ref: r.ref, name: r.name }, b = { kind: o.kind, ref: o.ref, name: o.name };
      swap(r, [redo({ ...r, ...b })]); swap(/** @type {Room} */ (rooms.find((x) => x.id === o.id)), [redo({ ...o, ...a })]);
    }
  });
  const fit = L.fit.map((f) => ({ ...f, got: Math.max(0, rooms.filter((r) => (r.kind === 'space' || r.kind === 'lobby') && r.ref === f.id).length) }));
  return { ...L, rooms, fit, unmet: fit.filter((f) => f.got < f.asked).map((f) => f.id), score: scoreOf(rooms, specs, multiArea(plate)), ...(bad.length ? { rejected: bad } : {}) };
}

