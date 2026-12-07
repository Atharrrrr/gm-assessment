// @ts-check
// FEAT-29/33: deterministic floor layout for a plate of any shape. Rooms line the façade, the corridor follows the plate one room-depth in,
// the core stands deep inside (or in the quietest side of a slim plate). Programme spaces are placed first, units fill the rest, so no
// façade is wasted. Tags: A = assumption (design practice). Pure JS, no DOM.
import { clip } from '../geo/clip.js';
import { multiArea } from '../geo/polygon.js';
import { angleOf, areaLeft, xAtArea, bboxPts, gap } from './geom.js';
import { AREA, MIN_W, interior, cornerInterior } from './units.js';
import { applyEdits } from './edits.js';
import { ringA, half, inConvex, isConvex, depthIn, deepest, cleanRing, mainSides, sidesOf, angleAt, inset, box, path, frameOf } from './plate.js';
import { coreNeeds, coreSize, placeCentral, makeCore, coreParts } from './core.js';

/** @typedef {[number, number]} XY */
/** @typedef {import('../p3.d.ts').SpaceReq} SpaceReq */
/** @typedef {import('../p3.d.ts').FloorLayout} FloorLayout */
/** @typedef {import('../p3.d.ts').Room} Room */
/** @typedef {import('../types').MultiPoly} MP */
/** @typedef {import('./core.js').Core} Core */
/** @typedef {{ plate: MP, floor: number, floors: number, type: string, program?: import('../p3.d.ts').Program|null, mix?: Record<string, number>, sizes?: Record<string, number>, podium?: number, roadDir: number|XY, f2f?: number, gfa?: number, cores?: (Core|null)[], edits?: import('../p3.d.ts').Edit[] }} LayoutIn */

/** A: how each kind of floor is planned: room depth range, corridor width, best size of a corner room, smallest room (m, m²). */
const MODE = {
  home: { dMin: 5, dMax: 7.8, deep: 9.4, corr: 1.8, tip: 74, min: 20 }, hotel: { dMin: 5, dMax: 8.4, deep: 9.6, corr: 1.8, tip: 56, min: 20 },
  office: { dMin: 6, dMax: 13, deep: 13, corr: 1.8, tip: 240, min: 35 }, shop: { dMin: 6, dMax: 14, deep: 14, corr: 2.4, tip: 220, min: 18 }, public: { dMin: 5, dMax: 12, deep: 14, corr: 2, tip: 170, min: 20 },
};
const SPUR = 1.5, MIN_PLATE = 110; // A: width of a corridor spur into a sharp corner; smallest plate that can hold a core and a room
/** Most programme spaces placed on one floor (lobby included). */
export const MAX_ITEMS = 40;
const LOBBY_IDS = ['lobby', 'reception'];

/** Spaces of the programme that sit on this floor. @param {import('../p3.d.ts').Program|null|undefined} prog @param {number} floor */
export function specsOn(prog, floor) {
  return (prog ? prog.spaces : []).filter((s) => s.floors.mode === 'all' || (s.floors.list || []).includes(floor) || (s.floors.mode === 'one' && !s.floors.list.length && floor === 0));
}
const unitMode = (/** @type {string} */ type) => (type === 'office' ? MODE.office : type === 'retail' ? MODE.shop : type === 'hotel' ? MODE.hotel : MODE.home);
/** Shops on this floor? @param {string} type @param {number} floor @param {number} [podium] floors of shops in a mixed building */
export const isShopFloor = (type, floor, podium = 1) => type === 'retail' || (type === 'mixed' && floor < Math.max(1, podium));

/** @param {LayoutIn} o @returns {FloorLayout} */
export function layoutFloor(o) {
  const specs = specsOn(o.program, o.floor), a = angleOf(o.roadDir);
  /** @type {FloorLayout} */ let L;
  try { L = build(o, specs, a); } catch { L = fail(o.floor, a, specs, 'layout error'); }
  return o.edits && o.edits.length && L.ok ? { ...applyEdits(L, o.plate, o.edits, specs), applied: o.edits.length } : L;
}
function fail(/** @type {number} */ floor, /** @type {number} */ angle, /** @type {SpaceReq[]} */ specs, /** @type {string} */ reason) {
  return /** @type {FloorLayout} */ ({ floor, ok: false, reason, angle, rooms: [], score: scoreOf([], [], 0), unmet: specs.map((s) => s.id), fit: specs.map((s) => ({ id: s.id, asked: Math.max(1, s.qty), got: 0, free: 0 })) });
}

/** The core of one tower: placed once, on the highest full floor, so lifts and stairs line up on every floor.
 * @param {XY[]} ring0 @param {{ type: string, floors: number, gfa: number, heightM: number, roadDir: number|XY, deepIn?: XY[] }} o deepIn: a larger floor below, in which the core must stand deep @returns {Core|null} */
export function planCore(ring0, o) {
  const ring = cleanRing(ring0); if (ringA(ring) < MIN_PLATE) return null;
  const sides = mainSides(ring, 4.5), need = coreNeeds(o), m = unitMode(o.type), A = ringA(ring), pole = deepest(ring), big = need.lifts > 1 || A > 420;
  const size = coreSize(need, !big);
  const cen = placeCentral(ring, size.w, size.h, sides);
  if (cen && cen.depth - m.corr >= m.dMin) return makeCore(cen.c, cen.u, size.w, size.h, cen.depth, true, need);
  // slim plate: the core takes a bay of the side with the least value (not the road side, long enough)
  const r = typeof o.roadDir === 'number' ? [Math.cos(o.roadDir), Math.sin(o.roadDir)] : o.roadDir, thick = 2 * pole.d, gallery = pole.d < 5 + m.corr / 2 - 0.05;
  const h = gallery ? Math.max(2.6, Math.min(5.2, thick * 0.5)) : Math.max(2.6, Math.min(m.dMax, pole.d - m.corr / 2)), w = Math.max(need.lifts > 1 ? 4.6 : 3, Math.min(size.w * size.h, 0.22 * A) / h);
  let best = /** @type {{ c: XY, u: XY, v: number, out: number }|null} */ (null);
  for (const e of sidesOf(sides)) {
    const f = frameOf(e), facing = -(e.n[0] * r[0] + e.n[1] * r[1]);
    for (const dx of [0, 0.15, -0.15, 0.3, -0.3]) {
      const px = f.to(pole.p)[0] + dx * e.L, x = Math.min(Math.max(px, w / 2), Math.max(w / 2, e.L - w / 2)), c = f.from([x, h / 2 + (gallery && thick > h + 4.5 ? Math.min(m.corr, 1.8) : 0)]), b = box(c, e.u, w, h), out = w * h - multiArea(clip('intersection', [[b]], [[ring]]));
      const v = Math.min(e.L, 60) + (o.deepIn ? 4 * Math.min(10, ...b.map((p) => depthIn(/** @type {XY[]} */ (o.deepIn), p))) : -25 * Math.max(0, facing)) - 40 * out / (w * h) - 8 * Math.abs(dx) - 0.5 * Math.abs(x - px);
      if (!best || v > best.v) best = { c, u: e.u, v, out };
    }
  }
  return best && best.out < 0.35 * w * h ? makeCore(best.c, best.u, w, h, 0, false, need) : null;
}

/** @param {LayoutIn} o @param {SpaceReq[]} specs @param {number} angle @returns {FloorLayout} */
function build(o, specs, angle) {
  const plate = o.plate, A = multiArea(plate), pieces = plate.filter((p) => multiArea([p]) >= MIN_PLATE).sort((p, q) => multiArea([q]) - multiArea([p]));
  if (!pieces.length) return fail(o.floor, angle, specs, 'plate too small');
  const road = /** @type {XY} */ (typeof o.roadDir === 'number' ? [Math.cos(o.roadDir), Math.sin(o.roadDir)] : o.roadDir), rl = Math.hypot(...road) || 1; road[0] /= rl; road[1] /= rl;
  /** @type {{ sp: SpaceReq, id: string, done: boolean }[]} */ const items = [];
  if (o.floor === 0 && !isShopFloor(o.type, 0) && !specs.some((s) => LOBBY_IDS.includes(s.id))) items.push({ sp: /** @type {SpaceReq} */ ({ id: 'lobby', name: 'lobby', custom: false, qty: 1, areaM2: Math.max(30, Math.min(200, 0.08 * A)), shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: [], daylight: true, frontage: true }), id: 'lobby', done: false });
  for (const sp of specs) for (let k = 0; k < Math.max(1, sp.qty); k++) { if (items.length > 400) break; items.push({ sp, id: sp.qty > 1 ? `${sp.id}#${k + 1}` : sp.id, done: false }); }
  const strength = (/** @type {SpaceReq} */ s) => (LOBBY_IDS.includes(s.id) ? 20 : 0) + 4 * +s.frontage + 2 * +s.daylight + Math.min(3, s.areaM2 / 100);
  items.sort((p, q) => strength(q.sp) - strength(p.sp) || q.sp.areaM2 - p.sp.areaM2 || (p.id < q.id ? -1 : 1));
  const tried = items.slice(0, MAX_ITEMS);
  /** @type {Room[]} */ const rooms = [];
  const seqN = { n: 0, si: 0 };
  let ok = false, free = 0;
  pieces.forEach((pc, i) => { const r = onePiece(o, pc, tried, rooms, i ? 'b' + i + '-' : '', o.cores?.[i], road, seqN, i === 0 ? A : multiArea([pc])); ok ||= r.ok; free = Math.max(free, r.free); });
  if (!ok) return fail(o.floor, angle, specs, 'no room for the core');
  const fit = specs.map((s) => ({ id: s.id, asked: Math.max(1, s.qty), got: items.filter((x) => x.sp === s && x.done).length, free }));
  return { floor: o.floor, ok: true, angle, rooms, score: scoreOf(rooms, specs, A), unmet: fit.filter((f) => f.got < f.asked).map((f) => f.id), fit };
}

/** Lay out one tower of the plate. Adds its rooms to `rooms`.
 * @param {LayoutIn} o @param {XY[][]} pc @param {{ sp: SpaceReq, id: string, done: boolean }[]} items @param {Room[]} rooms @param {string} pre @param {Core|null|undefined} core0 @param {XY} road @param {{ n: number, si: number }} seqN @param {number} A */
function onePiece(o, pc, items, rooms, pre, core0, road, seqN, A) {
  const ring = cleanRing(/** @type {XY[]} */ (pc[0])), area = ringA(ring), heightM = (o.f2f || 3) * o.floors, size = { ...AREA, ...(o.sizes || {}) };
  const core1 = core0 === undefined || (core0 && !core0.ring.every((p) => depthIn(ring, p) > -1.5)) ? planCore(ring, { type: o.type, floors: o.floors, gfa: o.gfa ?? A * o.floors, heightM, roadDir: o.roadDir }) : core0;
  if (!core1) return { ok: false, free: 0 };
  const core = core1;
  const shops = isShopFloor(o.type, o.floor, o.podium), asked = items.filter((x) => !x.done).reduce((s, x) => s + x.sp.areaM2, 0);
  const m0 = shops ? MODE.shop : o.floor === 0 || asked > 0.45 * area ? MODE.public : unitMode(o.type);
  const top = m0 === MODE.home ? Math.max(...['studio', 'one', 'two'].map((k) => ((o.mix ?? {})[k] > 0 ? size[k] : 0)), 30) : m0 === MODE.hotel ? size.ksuite : 0, m = top ? { ...m0, tip: Math.min(m0.tip, 1.15 * top) } : m0; // a corner room is no larger than the largest home in the mix
  let sk = mainSides(ring, 4.5);
  const convex = isConvex(ring) && isConvex(sk), pole = deepest(ring), cd = Math.min(...core.ring.map((p) => depthIn(ring, p)));
  const gallery = pole.d < 5 + m.corr / 2 - 0.05;
  /* 1. corridor depth */
  let d = cd - m.corr >= m.dMin ? Math.min(m.dMax, cd - m.corr) : Math.min(m.dMax, pole.d - m.corr / 2 - 0.02);
  if (m.deep > m.dMax && cd - m.corr > m.dMax && area > 0 && convex) { // a deep plate: deeper rooms, so less of the dark middle is wasted
    const dark = multiArea(inset(sk, m.dMax + m.corr, true)) - ringA(core.ring); if (dark > 60) d = Math.min(m.deep, cd - m.corr);
  }
  /** @type {MP} */ let Q = [], I = [];
  /** @type {XY[][]} */ const halls = []; // corridor parts added to the ring: spurs, passages
  const plateMP = /** @type {MP} */ ([[ring]]);
  if (gallery) { // too thin for rooms on both sides: one corridor along the side of the core
    const s = sidesOf(sk).map((e) => ({ e, v: Math.abs(frameOf(e).to(core.c)[1]) + (core.central ? 0 : 5 * Math.hypot(e.u[0] - core.u[0], e.u[1] - core.u[1])) - 0.1 * e.L })).sort((p, q) => p.v - q.v)[0].e, f = frameOf(s);
    const c1 = core.ring.map(f.to), cx0 = Math.min(...c1.map((p) => p[0])), cx1 = Math.max(...c1.map((p) => p[0])), cy1 = Math.max(...c1.map((p) => p[1])), w = Math.min(m.corr, 1.8), T = 2 * pole.d;
    const R = (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ y0, /** @type {number} */ y1) => /** @type {XY[]} */ ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]).map(f.from);
    const long = s.L > 22, through = Math.min(...c1.map((p) => p[1])) > w - 0.15; // through: the corridor passes behind the core, from end to end
    const parts = long ? [R(-1, cx0, 0, w), R(cx1, s.L + 1, 0, w)] : [];
    if (through) parts.splice(0, 9, long ? R(-1, s.L + 1, 0, w) : R(cx0 - w, cx1 + w, 0, w)); else if (T - cy1 > w + 3) parts.push(R(cx0 - (long ? 0 : w), cx1 + (long ? 0 : w), cy1, cy1 + w)); else parts.push(R(cx0 - w, cx0, 0, Math.min(T, cy1)), R(cx1, cx1 + w, 0, Math.min(T, cy1)));
    const C = clip('difference', clip('intersection', clip('union', [[parts[0]]], ...parts.slice(1).map((p) => /** @type {MP} */ ([[p]]))), plateMP), [[core.ring]]);
    C.filter((p) => multiArea([p]) >= 1).forEach((p, i) => rooms.push(room(p, pre + 'cor-' + (i + 1), 'corridor')));
    const front = Math.max(...ring.map((p) => f.to(p)[1])), back = /** @type {import('./plate.js').Side} */ ({ ...s, a: f.from([s.L, front]), b: f.from([0, front]), u: [-s.u[0], -s.u[1]], n: [-s.n[0], -s.n[1]] }); // the rooms face the side across from the corridor
    const rest = clip('difference', plateMP, [[core.ring]], C), cut = (/** @type {number} */ x0, /** @type {number} */ x1, closed = false) => ({ side: back, convexRing: null, mp: clip('intersection', rest, [[R(x0, x1, -50, 200)]]), closed });
    return finish(through ? [cut(-500, cx0), cut(cx1, 500), cut(cx0, (cx0 + cx1) / 2, true), cut((cx0 + cx1) / 2, cx1, true)] : [{ side: back, convexRing: null, mp: rest }], [], [], null);
  }
  /* a straight slab, as most Bangkok condos and hotels have: one corridor from end wall to end wall, rooms on both long sides */
  const q4 = sidesOf(sk), li = q4.reduce((b, e, i) => (e.L > q4[b].L ? i : b), 0), [s1, s2] = [q4[(li + 1) % q4.length], q4[(li + 3) % q4.length]], wide = q4.length === 4 ? Math.max(s1.L, s2.L) : 99, sd = (wide - m.corr) / 2;
  const slab = top > 0 && convex && !core.central && q4.length === 4 && q4.every((_, j) => Math.abs(angleAt(q4, j) - Math.PI / 2) < 0.2) && Math.min(s1.L, s2.L) >= 2 * m.dMin + m.corr && sd <= m.deep + 0.6 && sd * sd > 0.9 * m.tip;
  const midOf = (/** @type {import('./plate.js').Side} */ e, /** @type {number} */ o2) => /** @type {XY} */ ([(e.a[0] + e.b[0]) / 2 - e.n[0] * o2, (e.a[1] + e.b[1]) / 2 - e.n[1] * o2]);
  if (slab) { d = sd; Q = /** @type {MP} */ ([[inConvex(path(midOf(s1, 2), midOf(s2, 2), m.corr), ring)]]); } else if (convex) {
    // drop the sides that do not reach the corridor depth: the sides next to them take over
    for (let guard = 0; guard < 12 && sk.length > 3; guard++) {
      const q = inset(sk, d, true); if (!q.length) { d = Math.max(2, d - 0.5); continue; }
      const es = sidesOf(sk), dead = es.findIndex((e) => !q[0][0].some((p, i, r) => { const z = r[(i + 1) % r.length], h1 = (p[0] - e.a[0]) * e.n[0] + (p[1] - e.a[1]) * e.n[1], h2 = (z[0] - e.a[0]) * e.n[0] + (z[1] - e.a[1]) * e.n[1]; return Math.abs(h1 - d) < 0.02 && Math.abs(h2 - d) < 0.02 && Math.hypot(z[0] - p[0], z[1] - p[1]) > 0.25; }));
      if (dead < 0) break;
      const p = es[(dead + es.length - 1) % es.length], n = es[(dead + 1) % es.length], cr = p.u[0] * n.u[1] - p.u[1] * n.u[0];
      if (cr < 0.2) { d -= 0.4; if (d < 3) break; continue; } // the sides next to it are near parallel: a shallower corridor keeps this one
      const t = ((n.a[0] - p.a[0]) * n.u[1] - (n.a[1] - p.a[1]) * n.u[0]) / cr, x = /** @type {XY} */ ([p.a[0] + t * p.u[0], p.a[1] + t * p.u[1]]);
      const k = sk.slice(); k[dead] = x; k.splice((dead + 1) % sk.length, 1); sk = cleanRing(k);
    }
    Q = inset(sk, d, true); I = inset(sk, d + m.corr, true);
  } else {
    const long = sidesOf(sk).filter((e) => e.L > 9), z = m.corr / 2; // every long side must have the corridor behind it (the arms of an L or a U)
    const reached = () => long.every((e) => depthIn(ring, [(e.a[0] + e.b[0]) / 2 + e.n[0] * (d + z), (e.a[1] + e.b[1]) / 2 + e.n[1] * (d + z)]) > d + z - 0.15);
    for (; d > 3.6; d -= 0.4) if (reached() && inset(ring, d + z - 0.05, false).length === 1) break;
    Q = inset(ring, d, false); I = inset(ring, d + m.corr, false);
  }
  if (!Q.length) return { ok: false, free: 0 };
  if (multiArea(I) < 14 && !core.central) I = [];
  const S = slab ? [q4[li], q4[(li + 2) % 4]] : sidesOf(sk), n = S.length;

  /* 2. corners: one room in each corner; a sharp corner gets a corridor spur so its room keeps a good size */
  /** @type {({ ring: XY[], v: XY, door: XY, f: number, fp: number, ax?: { v: XY, u: XY, w: XY, f: number, g: number } }|null)[]} */ const tips = S.map((e, j) => {
    if (slab) return null;
    const th = angleAt(S, j), al = th / 2, pe = S[(j + n - 1) % n];
    if (th > 2.5 || th < 0.2) return null;
    const bis = /** @type {XY} */ ([e.u[0] * Math.cos(al) - e.u[1] * Math.sin(al), e.u[0] * Math.sin(al) + e.u[1] * Math.cos(al)]), v = e.a;
    const kite = (/** @type {number} */ t) => { const f = t / Math.tan(al), s = t / Math.sin(al); return /** @type {XY[]} */ ([v, [v[0] + e.u[0] * f, v[1] + e.u[1] * f], [v[0] + bis[0] * s, v[1] + bis[1] * s], [v[0] - pe.u[0] * f, v[1] - pe.u[1] * f]]); };
    const inPlate = (/** @type {XY[]} */ r) => (convex ? inConvex(r, ring) : biggest(clip('intersection', [[r]], plateMP)));
    let t = Math.min(d, 0.48 * Math.min(e.L, pe.L) * Math.tan(al));
    if (ringA(inPlate(kite(t))) < Math.max(m.min * 0.9, 18)) return null;
    if (th < 1.35) { let lo = 2.6, hi = t; if (ringA(inPlate(kite(t))) > m.tip * 1.2) { for (let k = 0; k < 14; k++) { const mid = (lo + hi) / 2; if (ringA(inPlate(kite(mid))) > m.tip) hi = mid; else lo = mid; } t = hi; } }
    const sD = t / Math.sin(al) - 0.6, qD = d / Math.sin(al) + 0.6, at = (/** @type {number} */ s) => /** @type {XY} */ ([v[0] + bis[0] * s, v[1] + bis[1] * s]);
    if (depthIn(ring, at(qD - 0.6)) < d - 0.3) return null; // the corner line does not reach the corridor
    halls.push(path(at(sD), at(qD), SPUR));
    const k = inPlate(half(kite(t), -bis[0], -bis[1], -(bis[0] * v[0] + bis[1] * v[1] + sD)));
    const tip = k.reduce((b, p) => ((p[0] - at(sD)[0]) * bis[0] + (p[1] - at(sD)[1]) * bis[1] < (b[0] - at(sD)[0]) * bis[0] + (b[1] - at(sD)[1]) * bis[1] ? p : b), k[0]);
    const kc = k.length && multiArea(clip('intersection', [[k]], [[core.ring]])) > 0.2 ? biggest(clip('difference', [[k]], [[core.ring]])) : k;
    return ringA(kc) > 8 ? { ring: kc, v: tip, door: at(sD), f: t / Math.tan(al), fp: t / Math.tan(al), ax: th > 1.05 && th < 2.2 ? { v, u: e.u, w: /** @type {XY} */ ([-pe.u[0], -pe.u[1]]), f: t / Math.tan(al), g: t / Math.sin(th) } : undefined } : null;
  });
  // a stretch of façade too short for a room between two corner rooms: each corner room takes half
  S.forEach((e, k) => {
    const t0 = tips[k], t1 = tips[(k + 1) % n], g = t0 && t1 ? e.L - t0.f - t1.fp : 99; // f: length the corner room takes on its own side; fp: on the side before it
    if (!t0 || !t1 || g < 0.1 || g > 2.8) return;
    const f = frameOf(e), mid = t0.f + g / 2, top = Math.min(...[t0, t1].map((x) => f.to(x.door)[1])) - 0.05;
    for (const [tp, x0, x1] of /** @type {[NonNullable<typeof t0>, number, number][]} */ ([[t0, t0.f - 0.02, mid], [t1, mid, e.L - t1.fp + 0.02]])) {
      const add = clip('intersection', [[/** @type {XY[]} */ ([[x0, 0], [x1, 0], [x1, top], [x0, top]]).map(f.from)]], plateMP);
      const u = clip('difference', clip('union', [[tp.ring]], add), [[core.ring]], ...halls.map((h) => /** @type {MP} */ ([[h]]))); if (u.length) tp.ring = cleanRing(biggest(u));
    }
    t0.f = mid; t1.fp = e.L - mid;
  });

  /* 3. the band of rooms along each side */
  /** @type {{ side: import('./plate.js').Side, convexRing: XY[]|null, mp: MP }[]} */ const bands = [];
  let taken = /** @type {MP[]} */ ([]);
  S.forEach((e, k) => {
    if (slab) { // the part of the plate on this side of the corridor
      const a = midOf(s1, 0), b = midOf(s2, 0), l = Math.hypot(b[0] - a[0], b[1] - a[1]), s = Math.sign((e.a[0] - a[0]) * -(b[1] - a[1]) + (e.a[1] - a[1]) * (b[0] - a[0])), nx = -s * (b[1] - a[1]) / l, ny = s * (b[0] - a[0]) / l;
      bands.push({ side: e, convexRing: half(ring, nx, ny, nx * a[0] + ny * a[1] + m.corr / 2).map(frameOf(e).to), mp: [] }); return;
    }
    const f = frameOf(e), t0 = tips[k], t1 = tips[(k + 1) % n], a0 = angleAt(S, k) / 2, a1 = angleAt(S, (k + 1) % n) / 2;
    let x0 = t0 ? t0.f : a0 > Math.PI / 2 ? -d : 0, x1 = t1 ? e.L - t1.fp : a1 > Math.PI / 2 ? e.L + d : e.L;
    if (x1 - x0 < 0.4) return;
    let r = /** @type {XY[]} */ ([[x0, 0], [x1, 0], [x1, d], [x0, d]]);
    r = half(r, Math.sin(a0), -Math.cos(a0), t0 ? SPUR / 2 : 0); // the bisector at each end (or the edge of the spur)
    r = half(r, -Math.sin(a1), -Math.cos(a1), -Math.sin(a1) * e.L + (t1 ? SPUR / 2 : 0));
    if (r.length < 3) return;
    const w = r.map(f.from);
    if (convex) bands.push({ side: e, convexRing: inConvex(w, ring).map(f.to), mp: [] });
    else {
      let mp = clip('intersection', [[w]], plateMP); mp = clip('difference', mp, Q, ...taken, ...tips.flatMap((x) => (x ? [/** @type {MP} */ ([[x.ring]])] : [])), ...halls.map((x) => /** @type {MP} */ ([[x]])));
      mp = mp.filter((p) => multiArea([p]) > 3); if (!mp.length) return;
      taken.push(mp); bands.push({ side: e, convexRing: null, mp });
    }
  });

  /* 4. the middle: core, the way to it, service rooms */
  const cr = /** @type {MP} */ ([[core.ring]]), cu = core.u, cn = /** @type {XY} */ ([-cu[1], cu[0]]);
  /** @type {MP} */ let mid = [];
  const along = core.h >= 5 ? cu : cn, half0 = core.h >= 5 ? core.w / 2 : core.h / 2;
  if (I.length) {
    for (const sg of [1, -1]) halls.push(path([core.c[0] + along[0] * sg * half0, core.c[1] + along[1] * sg * half0], reach(core.c, along, sg, half0, I), 2.2));
    mid = clip('difference', I, cr, ...halls.map((x) => /** @type {MP} */ ([[x]])));
  } else if (cd > d + 0.4 || !touches(core.ring, Q)) { // the core does not meet the corridor: a short passage joins them
    const q = nearest(Q, core.c); halls.push(path(core.c, q, 2));
  }
  const ringMP = I.length ? clip('difference', Q, I) : Q;
  let C = clip('intersection', clip('union', ringMP, ...halls.map((x) => /** @type {MP} */ ([[x]]))), plateMP);
  C = clip('difference', C, cr);
  C.filter((p) => multiArea([p]) >= 1).forEach((p, i) => rooms.push(room(p, pre + 'cor-' + (i + 1), 'corridor')));
  return finish(bands, tips, mid.filter((p) => multiArea([p]) >= 3), halls);

  /** Core, spaces, units. @param {{ side: import('./plate.js').Side, convexRing: XY[]|null, mp: MP, closed?: boolean }[]} bs @param {typeof tips} tps @param {MP} middle @param {XY[][]|null} hs */
  function finish(bs, tps, middle, hs) {
    const cc = biggest(clip('intersection', [[core.ring]], plateMP));
    rooms.push({ ...room([cc], pre + 'core', 'core'), ref: 'core', parts: coreParts(core), core: { lifts: core.lifts, stairs: core.stairs } });
    /** A slot: a stretch of façade. x range [xa, xb] is still free.
     * @type {{ side: import('./plate.js').Side, f: ReturnType<typeof frameOf>, ring: XY[], xa: number, xb: number, facing: number, last: string, closed: boolean }[]} */ const slots = [];
    /** @type {XY[][]} */ const behind = []; // dark space between a core on the façade and the corridor
    const addSlot = (/** @type {import('./plate.js').Side} */ side, /** @type {XY[]} */ r, closed = false) => {
      if (ringA(r) < 2) return;
      const b = bboxPts(r); slots.push({ side, f: frameOf(side), ring: r, xa: b.x0, xb: b.x1, facing: -(side.n[0] * road[0] + side.n[1] * road[1]), last: '', closed });
    };
    for (const b of bs) {
      const f = frameOf(b.side);
      if (b.convexRing) { // cut the core (and the way to it) out of the band
        let r = [b.convexRing];
        const blocks = [core.ring, ...(hs && !I.length ? hs.slice(tips.filter(Boolean).length) : [])].map((x) => inConvex(x.map(f.to), /** @type {XY[]} */ (b.convexRing))).filter((x) => ringA(x) > 0.4);
        blocks.slice(0, 1).forEach((bl) => { const q = bboxPts(bl), z = half(half(half(/** @type {XY[]} */ (b.convexRing), 1, 0, q.x0), -1, 0, -q.x1), 0, 1, q.y1); if (ringA(z) > 3) behind.push(z.map(f.from)); });
        for (const bl of blocks) { const q = bboxPts(bl); r = r.flatMap((z) => [half(z, -1, 0, -q.x0), half(z, 1, 0, q.x1)]).filter((z) => ringA(z) > 2); }
        r.forEach((z) => addSlot(b.side, z));
        for (const bl of blocks.slice(0, 1)) { // the strip of façade in front of the core has no corridor: the rooms on its two sides take half of it each
          const q = bboxPts(bl), z = q.y0 > 2.2 ? half(half(half(/** @type {XY[]} */ (b.convexRing), 1, 0, q.x0), -1, 0, -q.x1), 0, -1, -q.y0) : [], xm = (q.x0 + q.x1) / 2, far = bboxPts(/** @type {XY[]} */ (b.convexRing)), both = q.x0 - far.x0 > 3 && far.x1 - q.x1 > 3;
          if (z.length) (both ? [half(z, -1, 0, -xm), half(z, 1, 0, xm)] : [z]).forEach((x) => addSlot(b.side, x, true));
        }
      } else clip('difference', b.mp, [[core.ring]]).forEach((p) => addSlot(b.side, p[0].map(f.to), b.closed));
    }
    const spots = tps.flatMap((x) => (x ? [{ ...x, used: false }] : []));
    const back = behind.flatMap((z) => clip('difference', [[z]], [[core.ring]], ...rooms.filter((r) => r.kind === 'corridor').map((r) => /** @type {MP} */ ([[r.poly, ...(r.holes ?? [])]])))).filter((p) => p.length === 1 && multiArea([p]) >= 3);
    let midR = [...middle, ...back].map((p) => p[0]);
    const areaOf = (/** @type {typeof slots[0]} */ s) => areaLeft([[s.ring]], s.xb) - areaLeft([[s.ring]], s.xa);
    const put = (/** @type {typeof slots[0]} */ s, /** @type {number} */ xa, /** @type {number} */ xb, /** @type {string} */ id, /** @type {Room['kind']} */ kind, /** @type {string|undefined} */ ref, flip = false) => {
      const p = big1(half(half(s.ring, 1, 0, xa), -1, 0, -xb)); if (p.length < 3 || ringA(p) < 1.5) return null;
      const W = p.map(s.f.from), xm = (xa + xb) / 2, top = topAt(p, kind === 'unit' && ref !== 'suite' && ref !== 'shop' ? xm + (flip ? -1 : 1) * 0.22 * (xb - xa) : xm);
      const r = room([W], id, kind, ref); r.daylight = bboxPts(p).y0 < 0.3; r.fr = [s.side.a[0], s.side.a[1], s.side.u[0], s.side.u[1]]; r.x = [xa, xb];
      if (top) r.door = [...s.f.from(top), s.side.u[0], s.side.u[1]];
      if (kind === 'unit' && ref) r.parts = interior(p, ref, flip).map((q) => ({ k: q.k, poly: q.poly.map(s.f.from) }));
      rooms.push(r); return r;
    };
    // a second way down: no stretch of façade is more than 40 m from a stair (A: design practice)
    const stairs = [core.c], STAIR = 3.2;
    for (let k = 0; k < 4 && bs.length; k++) {
      let far = /** @type {{ s: typeof slots[0], end: number, d: number, p: XY }|null} */ (null);
      for (const s of slots) if (s.xb - s.xa > STAIR + 6) for (const end of [0, 1]) { const p = s.f.from([end ? s.xb : s.xa, 2]), d = Math.min(...stairs.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))); if (!far || d > far.d) far = { s, end, d, p }; }
      if (!far || far.d < 40) break;
      const s = far.s, xa = far.end ? s.xb - STAIR : s.xa, r = put(s, xa, xa + STAIR, pre + 'stair' + (k + 1), 'core', 'stair'); stairs.push(far.p);
      if (!r) continue;
      r.core = { lifts: 0, stairs: 1 }; r.parts = [{ k: 'stair', poly: r.poly }];
      if (far.end) s.xb -= STAIR; else s.xa += STAIR;
    }
    /* spaces */
    const cent = (/** @type {Room} */ r) => { const b = bboxPts(r.poly); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };
    const bb = bboxPts(ring), diag = Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0);
    const kindOf = (/** @type {SpaceReq} */ s) => /** @type {Room['kind']} */ (LOBBY_IDS.includes(s.id) ? 'lobby' : 'space');
    for (const it of items) {
      if (it.done) continue;
      const sp = it.sp, a = sp.areaM2, near = rooms.filter((r) => sp.adjacent.includes(base(r.id))).map(cent);
      const pull = (/** @type {number[]} */ c) => near.reduce((s, q) => s + 2 * Math.hypot(q[0] - c[0], q[1] - c[1]) / diag, 0);
      if (!sp.daylight && !sp.frontage) { // rooms with no daylight need go to the middle first
        const i = midR.findIndex((r) => ringA(r) >= 0.85 * a);
        if (i >= 0) { const r = midR[i], rest = ringA(r) - a; if (rest < Math.max(6, 0.5 * a)) midR.splice(i, 1); const p = rest < Math.max(6, 0.5 * a) ? r : splitOff(r, a); if (p !== r) { const o2 = biggest(clip('difference', [[r]], [[p]])); if (o2.length) midR[i] = o2; else midR.splice(i, 1); }
          const q = room([p], pre + it.id, kindOf(sp), LOBBY_IDS.includes(sp.id) && sp.id === 'lobby' && sp.name === 'lobby' ? undefined : sp.id); rooms.push(q); it.done = true; continue; }
      }
      /** @type {{ v: number, go: () => boolean }[]} */ const cands = [];
      for (const s of slots) {
        const fa = areaOf(s); if (s.closed || fa < 0.86 * a || fa < 3) continue;
        const all = fa - a < Math.max(6, Math.min(m.min, 0.5 * a)), take = all ? fa : a;
        for (const end of all ? [0] : [0, 1]) {
          const L0 = areaLeft([[s.ring]], s.xa), xa = end ? xAtArea([[s.ring]], L0 + fa - take) : s.xa, xb = all ? s.xb : end ? s.xb : xAtArea([[s.ring]], L0 + take), c = s.f.from([(xa + xb) / 2, 3]);
          const w = xb - xa, dep = take / Math.max(w, 0.1);
          if (w < 1.6) continue;
          const roadD = -((c[0] - bb.x0) * road[0] + (c[1] - bb.y0) * road[1]) / diag;
          const v = (sp.frontage ? -3 * s.facing + 2 * roadD : s.facing * (sp.daylight ? 0.2 : 0.8)) + (sp.daylight || sp.frontage ? 0 : 0.5) + pull(c) + 0.35 * Math.abs(Math.log(Math.max(w, 0.1) / Math.max(dep, 0.1))) + 0.4 * (take - a) / a + (!sp.frontage && slots.some((x) => x.closed && x.side === s.side && areaOf(x) > 2) ? 2 : 0); // the rooms beside a core on the façade can grow in front of it: better for homes and offices
          cands.push({ v, go: () => { const r = put(s, xa, xb, pre + it.id, kindOf(sp), sp.name === 'lobby' ? undefined : sp.id); if (!r) return false; if (all) s.xa = s.xb; else if (end) s.xb = xa; else s.xa = xb; return true; } });
        }
      }
      for (const t of spots) { const ta = ringA(t.ring); if (t.used || ta < 0.86 * a || ta > 1.6 * a + 10) continue;
        const face = -((t.v[0] - t.door[0]) * -road[0] + (t.v[1] - t.door[1]) * -road[1]) / (Math.hypot(t.v[0] - t.door[0], t.v[1] - t.door[1]) || 1);
        cands.push({ v: (sp.frontage ? -2.4 * face : 0.1) + pull(t.v) + 0.4 * (ta - a) / a, go: () => { t.used = true; tipRoom(t, pre + it.id, kindOf(sp), sp.id); return true; } }); }
      cands.sort((p, q) => p.v - q.v);
      it.done = cands.slice(0, 5).some((c) => c.go());
    }
    const freeMax = Math.max(0, ...slots.filter((s) => !s.closed).map(areaOf), ...spots.filter((t) => !t.used).map((t) => ringA(t.ring)));
    /* units */
    const ut = shops ? 'retail' : o.type, fill = o.floor > 0 || shops;
    const kinds = ut === 'condo' || ut === 'mixed' ? ['studio', 'one', 'two'].filter((k) => (o.mix || {})[k] > 0) : ut === 'hotel' ? ['room', 'ksuite'] : [ut === 'office' ? 'suite' : 'shop'];
    if (!kinds.length) kinds.push('one');
    const minSize = Math.min(...kinds.map((k) => size[k])), nameFor = (/** @type {number} */ a) => kinds.reduce((b, k) => (Math.abs(Math.log(size[k] / a)) < Math.abs(Math.log(size[b] / a)) ? k : b), kinds[0]);
    const cnt = /** @type {Record<string, number>} */ ({});
    if (fill) {
      for (const t of spots) if (!t.used) { t.used = true; const a = ringA(t.ring); const k = nameFor(a); cnt[k] = (cnt[k] ?? 0) + 1; tipRoom(t, pre + 'u' + ++seqN.n, 'unit', k); }
      const beside = (/** @type {typeof slots[0]} */ s, /** @type {number} */ x) => slots.some((z) => z.closed && z.side === s.side && Math.min(Math.abs(z.xa - x), Math.abs(z.xb - x)) < 0.1), big2 = kinds.reduce((b, k) => (size[k] > size[b] ? k : b), kinds[0]);
      cnt[big2] = (cnt[big2] ?? 0) + slots.filter((s) => s.closed).length; // these will become large homes
      for (const s of slots) {
        const S0 = areaOf(s), L0 = areaLeft([[s.ring]], s.xa);
        if (s.xb - s.xa < 1.2 || S0 < 2) continue;
        if (s.closed) { put(s, s.xa, s.xb, pre + 'sv' + ++seqN.n, 'service', 'store'); continue; }
        if (S0 < Math.max(m.min * 0.85, kinds.length > 1 ? 0.62 * minSize : 0)) { put(s, s.xa, s.xb, pre + 'sv' + ++seqN.n, 'service', 'store'); continue; }
        const list = pickUnits(kinds, size, o.mix, S0, s.xb - s.xa, cnt); list.forEach((k) => { cnt[k] = (cnt[k] ?? 0) + 1; });
        if (beside(s, s.xb)) list.sort((a, b) => size[b] - size[a]); else if (beside(s, s.xa)) list.sort((a, b) => size[a] - size[b]); // the smallest home grows in front of the core
        const sum = list.reduce((q, k) => q + size[k], 0);
        let acc = 0, xa = s.xa;
        list.forEach((k, i) => {
          acc += size[k] * (S0 / sum); const xb = i === list.length - 1 ? s.xb : xAtArea([[s.ring]], L0 + acc), ar = areaLeft([[s.ring]], xb) - areaLeft([[s.ring]], xa);
          put(s, xa, xb, pre + 'u' + ++seqN.n, 'unit', Math.abs(Math.log(ar / size[k])) > 0.28 ? nameFor(ar) : k, i % 2 === 1); xa = xb;
        });
      }
    } else { // ground floor: what is left is free for the user to use
      slots.forEach((s) => { if (areaOf(s) >= 6) put(s, s.xa, s.xb, pre + 'free' + ++seqN.n, 'free', 'free'); });
      spots.forEach((t) => { if (!t.used) { t.used = true; tipRoom(t, pre + 'free' + ++seqN.n, 'free', 'free'); } });
    }
    midR.filter((r) => ringA(r) >= 3).forEach((r) => rooms.push(room([r], pre + 'sv' + ++seqN.n, 'service', 'store')));
    if (!convex) for (const c of rooms.filter((r) => r.kind === 'corridor' && r.id.startsWith(pre + 'cor'))) { // a corner room can reach a little into the corridor of a bent plate: the room wins
      const hit = rooms.filter((r) => r !== c && multiArea(clip('intersection', [[r.poly]], [[c.poly]])) > 0.2);
      if (hit.length) { const q = clip('difference', [[c.poly, ...(c.holes ?? [])]], ...hit.map((r) => /** @type {MP} */ ([[r.poly]]))).sort((a, b) => multiArea([b]) - multiArea([a]))[0]; if (q && multiArea([q]) >= 1) { c.poly = q[0]; if (q.length > 1) c.holes = q.slice(1); else delete c.holes; c.area = multiArea([q]); } else rooms.splice(rooms.indexOf(c), 1); }
    }
    joinClosed(rooms, pre, fill ? nameFor : null, m.min);
    return { ok: true, free: freeMax };

    function tipRoom(/** @type {typeof spots[0]} */ t, /** @type {string} */ id, /** @type {Room['kind']} */ kind, /** @type {string} */ ref) {
      const r = room([t.ring], id, kind, ref); r.daylight = true; r.door = [t.door[0], t.door[1], -(t.v[1] - t.door[1]), t.v[0] - t.door[0]]; const l = Math.hypot(r.door[2], r.door[3]) || 1; r.door[2] /= l; r.door[3] /= l;
      if (kind === 'unit') r.parts = cornerInterior(t.ring, t.v, t.door, ref, t.ax);
      rooms.push(r);
    }
  }
}

/** Nobody can enter a room with no wall on a corridor, so the room next to it takes the space: a home gets more bedrooms.
 * @param {Room[]} rooms @param {string} pre @param {((area: number) => string)|null} nameFor kind of unit for an area (null: the ground floor) @param {number} min smallest unit */
function joinClosed(rooms, pre, nameFor, min) {
  const near = (/** @type {XY[]} */ a, /** @type {Room} */ b) => [b.poly, ...(b.holes ?? [])].reduce((m, z) => m + sidesOf(a).reduce((n, e) => { let k = 0; for (let x = 0.15; x < e.L; x += 0.3) if (Math.abs(depthIn(/** @type {XY[]} */ (z), [e.a[0] + e.u[0] * x, e.a[1] + e.u[1] * x])) < 0.12) k++; return n + 0.3 * k; }, 0), 0);
  const way = rooms.filter((r) => r.kind === 'corridor' || r.kind === 'lobby'), own = rooms.filter((r) => r.id.startsWith(pre) && r.kind !== 'corridor' && r.kind !== 'lobby' && r.kind !== 'core');
  const shut = own.filter((r) => !way.some((c) => [c.poly, ...(c.holes ?? [])].some((z) => r.door && Math.abs(depthIn(/** @type {XY[]} */ (z), [r.door[0], r.door[1]])) < 0.1)) && !way.some((c) => near(/** @type {XY[]} */ (r.poly), c) >= 0.9)), open = own.filter((r) => !shut.includes(r)), done = new Set();
  for (const r of shut) {
    if (r.kind === 'space') continue;
    const n = open.map((x) => ({ x, v: near(/** @type {XY[]} */ (r.poly), x) })).filter((q) => q.v >= 1.2).map((q) => ({ ...q, v: q.v - (done.has(q.x) ? 50 : 0) - (q.x.kind === 'space' ? 20 : 0) })).sort((a, b) => b.v - a.v)[0], c0 = bboxPts(r.poly), k = 1 + 0.03 / Math.max(1, c0.x1 - c0.x0, c0.y1 - c0.y0), mx = (c0.x0 + c0.x1) / 2, my = (c0.y0 + c0.y1) / 2;
    const u = n ? [r.poly, r.poly.map((p) => /** @type {XY} */ ([mx + k * (p[0] - mx), my + k * (p[1] - my)]))].map((p) => clip('union', [[p]], [[n.x.poly]])).find((z) => z.length === 1 && z[0].length === 1) : null; // a hair larger the second time: rounding can leave a gap on the shared wall
    if (!n || !u) continue;
    const x = n.x; done.add(x); Object.assign(x, { poly: u[0][0], area: multiArea(u), daylight: x.daylight || r.daylight }); delete x.fr; delete x.x; rooms.splice(rooms.indexOf(r), 1);
    if (nameFor && x.daylight && x.kind === 'service' && x.area >= min) { x.kind = 'unit'; x.parts = []; }
    if (x.kind !== 'unit' || !nameFor) continue;
    x.ref = nameFor(x.area);
    if (x.ref === 'suite' || x.ref === 'shop') { x.parts = [{ k: x.ref === 'suite' ? 'work' : 'sales', poly: x.poly }]; continue; }
    const s = sidesOf(/** @type {XY[]} */ (r.poly)).reduce((b, e) => (e.L > b.L ? e : b)), m = s.u[0] * (s.a[0] + s.b[0]) / 2 + s.u[1] * (s.a[1] + s.b[1]) / 2; // two bedrooms, side by side
    x.parts = [...(x.parts ?? []).map((p) => ({ ...p, k: p.k === 'sleep' || p.k === 'bed' ? 'living' : p.k })), ...(r.area > 18 ? [half(/** @type {XY[]} */ (r.poly), s.u[0], s.u[1], m), half(/** @type {XY[]} */ (r.poly), -s.u[0], -s.u[1], -m)] : [r.poly]).map((poly) => ({ k: 'bed', poly }))];
  }
}
/** The units for one stretch of façade: they fill it, are wide enough, and bring the floor closest to the mix the user asked for.
 * @param {string[]} kinds @param {Record<string, number>} size @param {Record<string, number>|undefined} mix @param {number} S0 area of the stretch @param {number} W its width @param {Record<string, number>} cnt units on the floor so far */
function pickUnits(kinds, size, mix, S0, W, cnt) {
  const K = kinds.slice().sort((a, b) => size[a] - size[b]), share = /** @type {Record<string, number>} */ ({}), m = /** @type {Record<string, number>} */ (K[0] === 'room' ? { room: 92, ksuite: 8 } : mix ?? {});
  const tot = K.reduce((s, k) => s + (m[k] ?? 0), 0); K.forEach((k) => { share[k] = tot ? (m[k] ?? 0) / tot : 1 / K.length; });
  let best = /** @type {{ n: number[], v: number }|null} */ (null);
  const lim = (/** @type {string} */ k) => Math.min(24, Math.ceil(S0 / size[k] * 1.15)), w = (/** @type {string} */ k) => (MIN_W[k] ?? 3) - 0.15;
  for (let a = 0; a <= lim(K[0]); a++) for (let b = 0; b <= (K[1] ? lim(K[1]) : 0); b++) {
    // the third kind fills what is left
    const left = S0 - a * size[K[0]] - b * (size[K[1]] ?? 0), c0 = K[2] ? Math.max(0, Math.round(left / size[K[2]])) : 0;
    for (const c of K[2] ? [c0, Math.max(0, c0 - 1)] : [0]) {
      const n = [a, b, c], count = a + b + c; if (!count) continue;
      const sum = K.reduce((s, k, i) => s + n[i] * size[k], 0), scale = S0 / sum; if (count > 1 && K.reduce((s, k, i) => s + n[i] * w(k), 0) > W + 0.01) continue;
      const all = K.reduce((s, k) => s + (cnt[k] ?? 0), 0) + count, dev = K.reduce((s, k, i) => s + Math.abs(((cnt[k] ?? 0) + n[i]) / all - share[k]), 0);
      const v = 5 * Math.max(0, Math.abs(Math.log(scale)) - 0.08) + dev * Math.min(1, all / 6) + (scale < 0.86 ? 2 : 0);
      if (!best || v < best.v - 1e-9) best = { n, v };
    }
  }
  if (!best) return [K.reduce((b, k) => (Math.abs(Math.log(size[k] / S0)) < Math.abs(Math.log(size[b] / S0)) ? k : b), K[0])];
  // large units at the two ends of the stretch (they get the best corners), the small ones between them
  const list = /** @type {string[]} */ ([]); K.forEach((k, i) => { for (let z = 0; z < /** @type {{ n: number[] }} */ (best).n[i]; z++) list.push(k); });
  const out = /** @type {string[]} */ ([]); list.reverse().forEach((k, i) => (i % 2 ? out.push(k) : out.unshift(k)));
  const mid = Math.ceil(out.length / 2); return [...out.slice(0, mid).reverse(), ...out.slice(mid).reverse()];
}

/* ---- small helpers ---- */
const base = (/** @type {string} */ id) => id.replace(/^b\d+-/, '').replace(/#\d+$/, '');
const biggest = (/** @type {MP} */ mp) => /** @type {XY[]} */ (mp.length ? mp.reduce((b, p) => (ringA(p[0]) > ringA(b[0]) ? p : b))[0] : []);
/** half() on a concave ring can leave a zero-width bridge: keep the ring as it is when it is already simple. @param {XY[]} r */
const big1 = (r) => cleanRing(r);
/** y of the far (corridor) side of a ring at x, or null. @param {XY[]} r @param {number} x @returns {XY|null} */
function topAt(r, x) {
  let y = -Infinity;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; if ((p[0] - x) * (q[0] - x) <= 0 && Math.abs(p[0] - q[0]) > 1e-9) y = Math.max(y, p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0])); }
  return Number.isFinite(y) ? [x, y] : null;
}
/** Cut a piece of area a off a ring, across its long direction. @param {XY[]} r @param {number} a @returns {XY[]} */
function splitOff(r, a) {
  const e = sidesOf(r).reduce((b, q) => (q.L > b.L ? q : b)), f = frameOf(e), q = r.map(f.to), x = xAtArea([[q]], a);
  const p = cleanRing(half(q, -1, 0, -x)); return p.length ? p.map(f.from) : r;
}
/** @param {XY[]} r @param {MP} mp */
const touches = (r, mp) => mp.some((p) => p[0].some((q, i) => { const z = p[0][(i + 1) % p[0].length]; return [0, 0.25, 0.5, 0.75].some((k) => depthIn(r, [q[0] + k * (z[0] - q[0]), q[1] + k * (z[1] - q[1])]) > -0.3); }) || r.some((q) => depthIn(/** @type {XY[]} */ (p[0]), q) > -0.3));
/** Point of mp nearest to c. @param {MP} mp @param {XY} c @returns {XY} */
function nearest(mp, c) {
  let best = /** @type {XY} */ (mp[0][0][0]), bd = Infinity;
  for (const p of mp) p[0].forEach((a, i) => { const b = p[0][(i + 1) % p[0].length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / l2)), q = /** @type {XY} */ ([a[0] + t * dx, a[1] + t * dy]), d = Math.hypot(q[0] - c[0], q[1] - c[1]); if (d < bd) { bd = d; best = q; } });
  return best;
}
/** First point outside mp going from c along ±dir. @param {XY} c @param {XY} dir @param {number} sg @param {number} from @param {MP} mp @returns {XY} */
function reach(c, dir, sg, from, mp) { for (let t = from; t < from + 60; t += 0.4) { const p = /** @type {XY} */ ([c[0] + dir[0] * sg * t, c[1] + dir[1] * sg * t]); if (!mp.some((q) => depthIn(/** @type {XY[]} */ (q[0]), p) > 0)) return [p[0] + dir[0] * sg * 0.6, p[1] + dir[1] * sg * 0.6]; } return c; }
/** @param {XY[][]} pc @param {string} id @param {Room['kind']} kind @param {string} [ref] @returns {Room} */
function room(pc, id, kind, ref) {
  const poly = pc[0];
  return { id, kind, ...(ref ? { ref } : {}), poly, ...(pc.length > 1 ? { holes: pc.slice(1) } : {}), area: multiArea([pc]), daylight: false };
}
/** Score of a floor. Adjacency pair = two spaces of the programme on this floor; met when a copy of each is within 0.6 m (2.5 m across a corridor). @param {Room[]} rooms @param {SpaceReq[]} specs @param {number} plateA */
export function scoreOf(rooms, specs, plateA) {
  const use = rooms.filter((r) => r.kind === 'unit' || r.kind === 'space' || r.kind === 'lobby'), ids = new Set(specs.map((s) => s.id)), seen = new Set();
  let met = 0, tot = 0;
  for (const s of specs) for (const o of s.adjacent) {
    const k = [s.id, o].sort().join('|');
    if (!ids.has(o) || seen.has(k)) continue;
    seen.add(k); tot++;
    const bb = (/** @type {Room} */ r) => { const b = bboxPts(r.poly); return [b.x0, b.y0, b.x1, b.y1]; };
    const P = rooms.filter((r) => base(r.id) === s.id).map(bb), R = rooms.filter((r) => base(r.id) === o).map(bb);
    if (P.some((a) => R.some((b) => gap(a, b) <= 2.5))) met++;
  }
  const sum = (/** @type {(r: Room) => boolean} */ f) => rooms.filter(f).reduce((s, r) => s + r.area, 0);
  return { daylitPct: use.length ? Math.round(1000 * use.filter((r) => r.daylight).length / use.length) / 10 : 0, adjacencyMet: met, adjacencyTotal: tot,
    efficiency: plateA > 0 ? sum((r) => use.includes(r)) / plateA : 0, freeM2: sum((r) => r.kind === 'free'), coreM2: sum((r) => r.kind === 'core'), corridorM2: sum((r) => r.kind === 'corridor') };
}
