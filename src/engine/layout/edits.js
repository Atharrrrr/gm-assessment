// @ts-check
// FEAT-29/30: room records, the score, and user edits applied after generation.
import { clip } from '../geo/clip.js';
import { multiArea } from '../geo/polygon.js';
import { bboxPts, fromR, onOutline, gap } from './geom.js';

/** A: corridor width the layout draws (m). An edit cannot make a corridor narrower. A layout rule, not a legal check. */
export const CORR_M = 1.8;

/** @typedef {import('../p3.d.ts').Room} Room */
/** @typedef {import('../p3.d.ts').Edit} Edit */
/** @typedef {import('../p3.d.ts').SpaceReq} SpaceReq */
/** @typedef {import('../types').MultiPoly} MP */
const MIN_DAY = 1.5; // A: a room is daylit when 1.5 m or more of its edge lies on the plate outline

/** Build a Room from one clipped piece given in the plate frame. @param {[number, number][][]} piece @param {string} id @param {Room['kind']} kind @param {string|undefined} ref @param {MP} plate @param {number[]=} rectR */
export function roomOf(piece, id, kind, ref, plate, rectR) {
  const poly = piece[0], area = multiArea([piece]), b = bboxPts(poly);
  return /** @type {Room} */ ({ id, kind, ...(ref ? { ref } : {}), rect: rectR || [b.x0, b.y0, b.x1, b.y1], poly, area,
    daylight: kind !== 'core' && kind !== 'corridor' && onOutline(poly, plate) >= MIN_DAY });
}
const base = (/** @type {string} */ id) => id.replace(/#\d+$/, '');
/** Score of a floor. Adjacency pair = two spaces of the programme on this floor; met when a copy of each is within 0.6 m. @param {Room[]} rooms @param {SpaceReq[]} specs @param {number} plateA */
export function scoreOf(rooms, specs, plateA) {
  const use = rooms.filter((r) => r.kind === 'unit' || r.kind === 'space'), ids = new Set(specs.map((s) => s.id)), seen = new Set();
  let met = 0, tot = 0;
  for (const s of specs) for (const o of s.adjacent) {
    const k = [s.id, o].sort().join('|');
    if (!ids.has(o) || seen.has(k)) continue;
    seen.add(k); tot++;
    const A = rooms.filter((r) => base(r.id) === s.id), B = rooms.filter((r) => base(r.id) === o);
    if (A.some((a) => B.some((b) => gap(a.rect, b.rect) <= 0.6))) met++;
  }
  return { daylitPct: use.length ? Math.round(1000 * use.filter((r) => r.daylight).length / use.length) / 10 : 0, adjacencyMet: met, adjacencyTotal: tot,
    efficiency: plateA > 0 ? use.reduce((s, r) => s + r.area, 0) / plateA : 0 };
}

/** rect in frame R -> clipped piece in the plate frame, or null. @param {number[]} r @param {number} a @param {MP} plate */
function clipRect(r, a, plate) {
  const ring = /** @type {[number, number][]} */ ([[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map((p) => fromR(/** @type {[number, number]} */ (p), a)));
  const out = clip('intersection', plate, [[ring]]).sort((p, q) => multiArea([q]) - multiArea([p]));
  return out.length ? { piece: out[0], area: multiArea(out) } : null;
}
/**
 * Apply edits in order. A rejected edit changes nothing and is named in `reason`.
 * Rejected when: the id is missing or taken, the core is removed, a corridor becomes narrower than CORR_M, the room loses more than 5% of its area off the plate, or it overlaps another room by more than 0.5 m².
 * @param {import('../p3.d.ts').FloorLayout} L @param {MP} plate @param {Edit[]} edits @param {SpaceReq[]} specs
 * @returns {import('../p3.d.ts').FloorLayout}
 */
export function applyEdits(L, plate, edits, specs) {
  let rooms = L.rooms.slice(); const bad = /** @type {string[]} */ ([]);
  edits.forEach((e, n) => {
    const tag = `edit ${n + 1} (${e.op} ${e.op === 'add' ? e.room.id : e.id})`, cur = e.op === 'add' ? null : rooms.find((r) => r.id === e.id);
    if (e.op === 'add' ? rooms.some((r) => r.id === e.room.id) : !cur) return void bad.push(`${tag}: ${e.op === 'add' ? 'id exists' : 'no such room'}`);
    if (e.op === 'remove') return cur && cur.kind === 'core' ? void bad.push(`${tag}: the core stays`) : void (rooms = rooms.filter((r) => r !== cur));
    const r = e.op === 'add' ? e.room.rect : e.op === 'resize' ? e.rect : /** @type {Room} */ (cur).rect.map((v, i) => v + (i % 2 ? e.dy : e.dx));
    const nr = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])], c = clipRect(nr, L.angle, plate), ra = (nr[2] - nr[0]) * (nr[3] - nr[1]);
    if (!c || ra < 1) return void bad.push(`${tag}: empty`);
    if ((e.op === 'add' ? e.room.kind : /** @type {Room} */ (cur).kind) === 'corridor' && Math.min(nr[2] - nr[0], nr[3] - nr[1]) < CORR_M - 0.01) return void bad.push(`${tag}: corridor too narrow`);
    const old = cur ? cur.area / Math.max(1e-9, (cur.rect[2] - cur.rect[0]) * (cur.rect[3] - cur.rect[1])) : 1;
    if (c.area / ra < Math.min(0.95, old) - 0.02) return void bad.push(`${tag}: leaves the plate`);
    const hit = rooms.find((o) => o !== cur && gap(o.rect, nr) === 0 && multiArea(clip('intersection', [[o.poly]], [c.piece])) > 0.5);
    if (hit) return void bad.push(`${tag}: overlaps ${hit.id}`);
    const k = e.op === 'add' ? e.room.kind : /** @type {Room} */ (cur).kind, ref = e.op === 'add' ? e.room.ref : /** @type {Room} */ (cur).ref;
    const nrm = roomOf(c.piece, e.op === 'add' ? e.room.id : e.id, k, ref, plate, nr);
    nrm.area = c.area; // area of the clipped room
    rooms = cur ? rooms.map((o) => (o === cur ? nrm : o)) : [...rooms, nrm];
  });
  const A = multiArea(plate);
  return { ...L, rooms, unmet: L.unmet.filter((id) => !rooms.some((r) => base(r.id) === id)), score: scoreOf(rooms, specs, A), ...(bad.length ? { reason: bad.join('; ') } : {}) };
}
