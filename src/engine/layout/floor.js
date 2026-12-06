// @ts-check
// FEAT-29: deterministic floor layout. Band packing along a corridor with a central core, greedy placement of programme spaces, local swaps.
// Tags: A = assumption (no legal source read). Pure JS, no DOM.
import { clip } from '../geo/clip.js';
import { multiArea } from '../geo/polygon.js';
import { BIG, rect, angleOf, toR, fromR, swapXY, mapMP, bboxMP, areaLeft, xAtArea, cutX } from './geom.js';
import { AREA, seqOf } from './units.js';
import { roomOf, scoreOf, applyEdits, CORR_M } from './edits.js';

/** @typedef {import('../p3.d.ts').SpaceReq} SpaceReq */
/** @typedef {import('../p3.d.ts').FloorLayout} FloorLayout */
/** @typedef {import('../types').MultiPoly} MP */
const CORR = CORR_M, DMIN = 7.5, DMAX = 10, MIN_UNIT = 20; // A: corridor width, daylit band depth range, smallest unit kept (m, m²)
const HIGH_RISE_M = 23, SECOND_STAIR_LEN = 24; // A: high-rise from 23 m (Building Control Act, to confirm); a separate second stair when the corridor is 24 m or longer
const LIFT_M2 = 8, STAIR_M2 = 16, LIFT_PER_M2 = 8000; // A: lift with landing, fire stair with landing, one lift per 8,000 m² of total floor area

/** Most programme spaces placed on one floor (lobby included). */
export const MAX_ITEMS = 40;

/** Spaces of the programme that sit on this floor, one entry per copy. @param {import('../p3.d.ts').Program|null|undefined} prog @param {number} floor */
export function specsOn(prog, floor) {
  return (prog ? prog.spaces : []).filter((s) => s.floors.mode === 'all' || (s.floors.list || []).includes(floor) || (s.floors.mode === 'one' && !s.floors.list.length && floor === 0));
}
/** @param {{ plate: MP, floor: number, floors: number, type: string, program?: import('../p3.d.ts').Program|null, mix?: Record<string, number>, roadDir: number|[number, number], f2f?: number, edits?: import('../p3.d.ts').Edit[] }} o @returns {FloorLayout} */
export function layoutFloor(o) {
  const a = angleOf(o.roadDir), specs = specsOn(o.program, o.floor);
  /** @type {FloorLayout} */ let L;
  try { L = build(o, a, specs); } catch (e) { L = fail(o.floor, a, specs, 'layout error'); }
  return o.edits && o.edits.length && L.ok ? applyEdits(L, o.plate, o.edits, specs) : L;
}
function fail(/** @type {number} */ floor, /** @type {number} */ angle, /** @type {SpaceReq[]} */ specs, /** @type {string} */ reason) {
  return /** @type {FloorLayout} */ ({ floor, ok: false, reason, angle, rooms: [], score: { daylitPct: 0, adjacencyMet: 0, adjacencyTotal: 0, efficiency: 0 }, unmet: specs.map((s) => s.id) });
}
const stairsLiftsCore = (/** @type {number} */ A, /** @type {number} */ floors, /** @type {boolean} */ hi, /** @type {boolean} */ sep) =>
  Math.min(Math.max(1, hi || floors > 8 ? 2 : 1, Math.ceil(A * floors / LIFT_PER_M2)), 10) * LIFT_M2 + (hi && !sep ? 2 : 1) * STAIR_M2 + 8; // + 8 m² of shafts

/** @param {Parameters<typeof layoutFloor>[0]} o @param {number} a @param {SpaceReq[]} specs @returns {FloorLayout} */
function build(o, a, specs) {
  const { floor, plate, type } = o, R = mapMP(plate, (p) => toR(p, a)), b0 = bboxMP(R), swap = b0.y1 - b0.y0 > b0.x1 - b0.x0;
  const P = swap ? mapMP(R, swapXY) : R, bb = bboxMP(P), W = bb.x1 - bb.x0, D = bb.y1 - bb.y0, A = multiArea(P), L = W + D, hi = (o.f2f || 3) * o.floors >= HIGH_RISE_M;
  if (!(A >= 150) || D < DMIN + CORR) return fail(floor, a, specs, 'plate too small');
  const double = D >= 2 * DMIN + CORR, d = Math.min(DMAX, double ? (D - CORR) / 2 : D - CORR);
  let yc = double ? bb.y1 - d - CORR / 2 : bb.y1 - d - CORR / 2;
  if (double) { // A: corridor line where the plate is longest (concave plates), else the middle
    const lo = bb.y0 + d + CORR / 2, hi2 = bb.y1 - d - CORR / 2; yc = (lo + hi2) / 2;
    if (hi2 - lo > 0.1 && A < 0.98 * W * D) {
      let best = -1;
      for (let k = 0; k < 9; k++) { const y = lo + (hi2 - lo) * k / 8, v = multiArea(clip('intersection', P, rect(-BIG, y - CORR / 2, BIG, y + CORR / 2))) - Math.abs(y - (lo + hi2) / 2) * 1e-3; if (v > best) { best = v; yc = y; } }
    }
  }
  const slab = (/** @type {number} */ y0, /** @type {number} */ y1) => (y1 - y0 > 0.1 ? clip('intersection', P, rect(-BIG, y0, BIG, y1)) : /** @type {MP} */ ([]));
  const corr0 = slab(yc - CORR / 2, yc + CORR / 2), cb = corr0.length ? bboxMP(corr0) : null;
  if (!cb) return fail(floor, a, specs, 'no corridor');
  /** @type {{ id: string, mp: MP, outer: boolean, y0: number, y1: number }[]} */
  const regions = [{ id: 'N', mp: slab(bb.y1 - d, bb.y1), outer: true, y0: bb.y1 - d, y1: bb.y1 }];
  if (double) regions.unshift({ id: 'S', mp: slab(bb.y0, bb.y0 + d), outer: true, y0: bb.y0, y1: bb.y0 + d });
  const iy1 = double ? bb.y0 + d : bb.y0, iy0 = yc - CORR / 2; // interior (no outside wall) leftovers beside the corridor
  regions.push({ id: 'IS', mp: slab(iy1, iy0), outer: false, y0: iy1, y1: iy0 });
  if (double) regions.push({ id: 'IN', mp: slab(yc + CORR / 2, bb.y1 - d), outer: false, y0: yc + CORR / 2, y1: bb.y1 - d });
  // core: lifts + stairs at the middle of the corridor; a far second stair for long corridors of high-rise buildings
  const sep = hi && cb.x1 - cb.x0 >= SECOND_STAIR_LEN, ac = Math.min(stairsLiftsCore(A, o.floors, hi, sep), 0.2 * A), cw = Math.sqrt(ac * 1.4), ch = ac / cw, xc = (cb.x0 + cb.x1) / 2;
  const ky = Math.min(Math.max(yc, bb.y0 + ch / 2), bb.y1 - ch / 2), cuts = [clip('intersection', P, rect(xc - cw / 2, ky - ch / 2, xc + cw / 2, ky + ch / 2))]; // core stays inside the plate box
  if (sep) { const xe = xc - cb.x0 > cb.x1 - xc ? cb.x0 : cb.x1 - 3.2; cuts.push(clip('intersection', P, rect(xe, yc - 2.5, xe + 3.2, yc + 2.5))); }
  if (multiArea(cuts[0]) < 30 || multiArea(cuts[0]) > 0.4 * A) return fail(floor, a, specs, 'no room for the core');
  const hole = /** @type {MP} */ (cuts.flat());
  for (const r of regions) r.mp = r.mp.length ? clip('difference', r.mp, hole) : r.mp;
  const corr = clip('difference', corr0, hole);

  /** @type {import('../p3.d.ts').Room[]} */ const rooms = [];
  const toPlate = (/** @type {MP[number]} */ pc) => pc.map((r) => r.map((p) => fromR(swap ? swapXY(p) : p, a)));
  const add = (/** @type {MP[number]} */ pc, /** @type {string} */ id, /** @type {any} */ kind, /** @type {string|undefined} */ ref) => {
    const rq = pc[0].map((p) => (swap ? swapXY(p) : p)), xs = rq.map((p) => p[0]), ys = rq.map((p) => p[1]);
    const r = roomOf(toPlate(pc), id, kind, ref, plate, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    r.area = multiArea([pc]); rooms.push(r); return r;
  };
  cuts.flat().forEach((pc, i) => add(pc, i ? 'stair2' : 'core', 'core', 'core'));
  corr.filter((pc) => multiArea([pc]) >= 1).forEach((pc, i) => add(pc, 'cor-' + (i + 1), 'corridor', undefined));
  const cx0 = cuts[0].length ? (bboxMP(cuts[0]).x0 + bboxMP(cuts[0]).x1) / 2 : xc, cy0 = ky;

  // placement of the lobby and the programme spaces: strongest constraints first
  const roadD = (/** @type {number} */ x, /** @type {number} */ y) => (swap ? x - bb.x0 : y - bb.y0);
  /** @type {{ sp: SpaceReq, id: string, g: any }[]} */ const placed = [];
  const centre = (/** @type {string} */ id) => { const q = placed.filter((p) => p.g && (p.id === id || p.id.startsWith(id + '#'))); return q.length ? q.map((p) => p.g.c) : id === 'core' ? [[cx0, cy0]] : []; };
  const items = /** @type {{ sp: SpaceReq, id: string }[]} */ ([]);
  if (floor === 0) items.push({ sp: { id: 'lobby', name: 'lobby', custom: false, qty: 1, areaM2: Math.max(40, 0.06 * A), shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: ['core'], daylight: true, frontage: true }, id: 'lobby' });
  for (const sp of specs) for (let k = 0; k < Math.max(1, sp.qty); k++) items.push({ sp, id: sp.qty > 1 ? `${sp.id}#${k + 1}` : sp.id });
  const strength = (/** @type {SpaceReq} */ s) => (s.id === 'lobby' ? 10 : 0) + 2 * +s.frontage + 2 * +s.daylight + s.adjacent.length;
  items.sort((p, q) => strength(q.sp) - strength(p.sp) || (p.id < q.id ? -1 : 1));
  const unmet = /** @type {string[]} */ ([]);
  // the swap pass below grows about n^3: 40 spaces take ~0.1 s, 60 take ~3 s. Extra copies are reported as unmet.
  for (const it of items.splice(MAX_ITEMS)) if (!unmet.includes(it.sp.id)) unmet.push(it.sp.id);
  const cost = (/** @type {SpaceReq} */ sp, /** @type {{ c: number[], outer: boolean }} */ g) => {
    let c = (sp.frontage ? 3 : 0) * roadD(g.c[0], g.c[1]) / L + (sp.daylight || !g.outer ? 0 : 1);
    for (const adj of sp.adjacent) { const t = centre(adj); if (t.length) c += 2 * Math.min(...t.map((q) => Math.hypot(q[0] - g.c[0], q[1] - g.c[1]))) / L; }
    return c;
  };
  for (const it of items) {
    const sp = it.sp, ar = sp.areaM2, cands = [];
    for (const r of regions) {
      const tot = multiArea(r.mp); if ((sp.daylight && !r.outer) || tot < 0.9 * ar) continue;
      const aa = Math.min(ar, tot);
      for (let k = 0; k <= 6; k++) {
        const xs = xAtArea(r.mp, k / 6 * (tot - aa)), xe = xAtArea(r.mp, k / 6 * (tot - aa) + aa), g = { c: [(xs + xe) / 2, (r.y0 + r.y1) / 2], outer: r.outer };
        cands.push({ r, xs, xe, g, v: cost(sp, g) });
      }
    }
    cands.sort((p, q) => p.v - q.v);
    let ok = false;
    for (const c of cands.slice(0, 4)) {
      const part = cutX(c.r.mp, c.xs, c.xe)[0];
      if (!part || multiArea([part]) < 0.85 * Math.min(ar, multiArea(c.r.mp))) continue;
      c.r.mp = clip('difference', c.r.mp, [part]); placed.push({ sp, id: it.id, g: { ...c.g, part, c: c.g.c } }); ok = true; break;
    }
    if (!ok && !unmet.includes(sp.id)) unmet.push(sp.id);
  }
  // local swaps: exchange two places of similar size when the total cost drops
  const total = () => placed.reduce((s, p) => s + cost(p.sp, p.g), 0);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const p = placed[i], q = placed[j], ai = multiArea([p.g.part]), aj = multiArea([q.g.part]);
    if (p.sp.id === q.sp.id || Math.abs(ai - aj) > 0.25 * Math.max(ai, aj) || aj < 0.85 * p.sp.areaM2 || ai < 0.85 * q.sp.areaM2 || (p.sp.daylight && !q.g.outer) || (q.sp.daylight && !p.g.outer)) continue;
    const t0 = total(); [p.g, q.g] = [q.g, p.g];
    if (total() >= t0 - 1e-9) [p.g, q.g] = [q.g, p.g];
  }
  for (const p of placed) add(p.g.part, p.id, p.sp.id === 'lobby' ? 'lobby' : 'space', p.sp.id === 'lobby' ? undefined : p.sp.id);

  // fill the remaining daylit bands with units: shops on the ground floor (retail, mixed), else by type
  const shops = type === 'retail' || (type === 'mixed' && floor === 0), fill = floor > 0 || shops, ut = shops ? 'retail' : type;
  if (fill) {
    const types = ut === 'condo' || ut === 'mixed' ? ['studio', 'one', 'two'].filter((k) => (o.mix || {})[k] > 0) : [seqOf(ut, {}, 1)[0]], seq = seqOf(ut, o.mix || {}, 400);
    if (!types.length) types.push('one');
    let si = 0, n = 0;
    const order = floor === 0 && shops && type === 'mixed' ? regions.filter((r) => r.outer).sort((p, q) => roadD(0, p.y0) - roadD(0, q.y0)).slice(0, 1) : regions.filter((r) => r.outer);
    for (const r of order) {
      const tot = multiArea(r.mp); if (!tot) continue;
      const xmax = bboxMP(r.mp).x1; let xs = -BIG;
      for (let guard = 0; guard < 300 && tot - areaLeft(r.mp, xs) >= MIN_UNIT; guard++) {
        let ty = seq[si++ % seq.length], xe = BIG;
        const rem = tot - areaLeft(r.mp, xs), last = rem - AREA[ty] < MIN_UNIT;
        if (!last) xe = xAtArea(r.mp, areaLeft(r.mp, xs) + AREA[ty]); else xe = xmax + 1;
        const parts = cutX(r.mp, xs, xe); xs = xe;
        for (const pc of parts) {
          const ar = multiArea([pc]); if (ar < MIN_UNIT) continue;
          if (last) ty = types.reduce((b, k) => (Math.abs(AREA[k] - ar) < Math.abs(AREA[b] - ar) ? k : b), types[0]);
          add(pc, 'u' + ++n, 'unit', ty);
        }
      }
    }
  }
  return { floor, ok: true, angle: a, rooms, score: scoreOf(rooms, specs, A), unmet };
}
