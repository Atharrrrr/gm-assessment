// @ts-check
// FEAT-09: floor table. Groups equal floors into rows for the UI and for the accounting check.
/** @typedef {import('../types').Design} Design */
/** @typedef {{ label: string, short: string, from: number, to: number, count: number, z0: number, z1: number,
 *   areaEach: number, total: number, use: string, inFar: boolean }} TableRow */

const USE = { residential: 'homes', office: 'offices', hotel: 'hotel rooms', retail: 'shops', parking: 'car park', lobby: 'lobby', basement: 'car park' };
const SAME = 0.5; // m²: floors this close in area share a row

/**
 * @param {Design} design
 * @returns {{ rows: TableRow[], gfa: number, basementArea: number }}
 */
export function floorTable(design) {
  const rows = /** @type {TableRow[]} */ ([]);
  let gfa = 0, basementArea = 0;
  const fl = Array.isArray(design?.floors) ? design.floors.filter((f) => f && Number.isFinite(f.area)) : [];
  const up = fl.filter((f) => f.index >= 0).sort((a, b) => a.index - b.index);
  const down = fl.filter((f) => f.index < 0).sort((a, b) => b.index - a.index); // -1, -2, ...
  for (const [list, below] of /** @type {const} */ ([[up, false], [down, true]])) {
    /** @type {typeof fl[]} */ const groups = [];
    for (const f of list) {
      const g = groups[groups.length - 1];
      if (g && g[0].use === f.use && g[0].inFar === f.inFar && Math.abs(g[0].area - f.area) <= SAME && Math.abs(g[g.length - 1].index - f.index) === 1) g.push(f);
      else groups.push([f]);
    }
    for (const g of groups) {
      const a = g[0], b = g[g.length - 1], total = g.reduce((s, f) => s + f.area, 0), use = /** @type {keyof typeof USE} */ (a.use);
      const n = (/** @type {number} */ i) => (below ? -i : i + 1); // floor number: ground = 1, basement 1 = first level down
      const lo = n(a.index), hi = n(b.index), what = USE[use] || use;
      const word = below ? 'Basement' : 'Floor';
      const label = !below && a.index === 0 && g.length === 1 ? `Ground floor (${what})`
        : g.length === 1 ? `${word} ${lo} (${what})` : `${word}s ${lo}–${hi} (${what})`;
      rows.push({ label, short: below ? `B${lo}${g.length > 1 ? `–B${hi}` : ''}` : a.index === 0 && g.length === 1 ? 'G' : g.length > 1 ? `${lo}–${hi}` : `${lo}`,
        from: a.index, to: b.index, count: g.length, z0: Math.min(...g.map((f) => f.z0)), z1: Math.max(...g.map((f) => f.z1)),
        areaEach: total / g.length, total, use, inFar: a.inFar });
      if (below) basementArea += total; else if (a.inFar) gfa += total;
    }
  }
  return { rows, gfa, basementArea };
}
