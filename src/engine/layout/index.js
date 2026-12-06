// @ts-check
// FEAT-29: layout engine entry. layoutFloor for one floor, layoutDesign for all floors of one design (typical floors share one result).
import { layoutFloor, specsOn } from './floor.js';
import { multiArea } from '../geo/polygon.js';
export { layoutFloor, specsOn };
export { applyEdits, scoreOf } from './edits.js';

/** Area of the plate not covered by rooms (walls, shafts, services). @param {import('../p3.d.ts').FloorLayout} L @param {import('../types').MultiPoly} plate */
export const residual = (L, plate) => multiArea(plate) - L.rooms.reduce((s, r) => s + r.area, 0);

/**
 * @param {{ design: 'A'|'B'|'C', plates: { plate: import('../types').MultiPoly, parking?: boolean }[], type: string, program?: import('../p3.d.ts').Program|null, mix?: Record<string, number>, roadDir: number|[number, number], f2f?: number, edits?: Record<number, import('../p3.d.ts').Edit[]> }} o
 * plates[i] is floor i (0 = ground). @returns {import('../p3.d.ts').DesignLayout}
 */
export function layoutDesign(o) {
  const t0 = performance.now(), memo = /** @type {Map<string, import('../p3.d.ts').FloorLayout>} */ (new Map()), n = o.plates.length;
  const floors = o.plates.map((f, i) => {
    const ed = (o.edits || {})[i];
    if (f.parking) return /** @type {import('../p3.d.ts').FloorLayout} */ ({ floor: i, ok: true, reason: 'parking', angle: 0, rooms: [], score: { daylitPct: 0, adjacencyMet: 0, adjacencyTotal: 0, efficiency: 0 }, unmet: [] });
    const key = JSON.stringify([f.plate, i === 0, specsOn(o.program, i).map((s) => s.id), ed || null]), hit = memo.get(key);
    if (hit) return { ...hit, floor: i };
    const L = layoutFloor({ plate: f.plate, floor: i, floors: n, type: o.type, program: o.program, mix: o.mix, roadDir: o.roadDir, f2f: o.f2f, edits: ed });
    memo.set(key, L); return L;
  });
  return { design: o.design, floors, ms: performance.now() - t0 };
}
