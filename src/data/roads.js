// @ts-check
// FEAT-03 (facing road): road facts for a plot edge: name, class, lanes, carriageway width, planned ROW — and a ROW suggestion.
// No source holds the legal right-of-way (ROW) for existing roads (the BMA road-width field is empty; OSM width is rare),
// so the suggestion is always "estimated" and the user must confirm it.
import { bboxAround, localProjector, inRing } from './geo.js';
import * as bma from './bma.js';
import { Q, fact } from './provenance.js';

export const LANE_M = 3.25, FOOTPATH_M = 2.0; // assumptions A-10 (planning file 03)

const lines = (g) => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []);

/** Nearest line feature to p: distance (m), closest point and unit direction, in local metres about p. */
export function nearestLine(p, features) {
  const { toXY } = localProjector(p);
  /** @type {{ d: number, feature: any, at: number[], dir: number[] } | null} */
  let best = null;
  for (const f of features) for (const line of lines(f.geometry)) {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = toXY(line[i - 1]), [bx, by] = toXY(line[i]);
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      if (!L2) continue;
      const t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / L2));
      const cx = ax + t * dx, cy = ay + t * dy, d = Math.hypot(cx, cy), L = Math.sqrt(L2);
      if (!best || d < best.d) best = { d, feature: f, at: [cx, cy], dir: [dx / L, dy / L] };
    }
  }
  return best;
}

/**
 * Width of the carriageway polygon across the road at point `at` (local metres), measured along the normal.
 * Returns null if `at` is not inside a road polygon.
 */
export function crossWidth(origin, at, dir, areaFeatures) {
  const { toXY } = localProjector(origin);
  const n = [-dir[1], dir[0]];
  for (const f of areaFeatures) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
    for (const poly of polys) {
      const rings = poly.map((r) => r.map(toXY));
      if (!inRing(at, rings[0]) || rings.slice(1).some((h) => inRing(at, h))) continue;
      let plus = Infinity, minus = Infinity;
      for (const r of rings) for (let i = 1; i < r.length; i++) {
        const s = hit(at, n, r[i - 1], r[i]);
        if (s > 0) plus = Math.min(plus, s); else if (s < 0) minus = Math.min(minus, -s);
      }
      if (Number.isFinite(plus) && Number.isFinite(minus)) return plus + minus;
    }
  }
  return null;
}

/** Signed distance along ray (o, d) to segment ab, or NaN when they do not cross. */
function hit(o, d, a, b) {
  const ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
  if (Math.abs(den) < 1e-12) return NaN;
  const wx = a[0] - o[0], wy = a[1] - o[1];
  const s = (wx * ey - wy * ex) / den, u = (wx * d[1] - wy * d[0]) / den;
  return u >= 0 && u <= 1 ? s : NaN;
}

/**
 * Collect road evidence near a plot edge midpoint.
 * @param {[number, number]} lngLat midpoint of the plot edge that faces the road
 * @param {{ searchM?: number, fetchImpl?: typeof fetch }} [opts]
 */
export async function roadEvidence(lngLat, opts = {}) {
  const { searchM = 60, ...http } = opts; // BMA GIS only: Overpass is not a runtime source
  const bbox = bboxAround(lngLat, searchM);
  const [cl, areas, planned] = await Promise.all([
    bma.roadCentrelines(bbox, http), bma.roadAreas(bbox, http), bma.plannedRoads(bboxAround(lngLat, 150), http),
  ]);
  const sources = Object.fromEntries([['bmaCentrelines', cl], ['bmaRoadAreas', areas], ['bmaPlannedRoads', planned]]
    .map(([k, r]) => [k, r.ok ? 'ok' : r.error.message]));

  const near = cl.ok ? nearestLine(lngLat, cl.data.features) : null;
  const road = near && near.d <= searchM ? near.feature.properties : null;
  const carriageM = near && areas.ok ? crossWidth(lngLat, near.at, near.dir, areas.data.features) : null;

  /** @type {{ value: number, quality: string, basis: string }[]} */
  const rowCandidates = [];
  if (road?.rowM.value) rowCandidates.push(road.rowM);
  if (carriageM) rowCandidates.push(fact(round(carriageM + 2 * FOOTPATH_M), Q.ESTIMATED, `BMA carriageway ${round(carriageM)} m + 2 × ${FOOTPATH_M} m footpath`));
  const lanes = road?.lanes.value;
  if (lanes) rowCandidates.push(fact(round(lanes * LANE_M + 2 * FOOTPATH_M), Q.ESTIMATED, `${lanes} lanes × ${LANE_M} m + 2 × ${FOOTPATH_M} m`));

  return {
    ok: cl.ok || areas.ok,
    road: road && near ? {
      name: road.name, roadClass: road.roadClass, lanes: road.lanes, rowOfficial: road.rowM, distanceM: round(near.d),
      match: fact(road.name, Q.INFERRED, `nearest BMA centreline, ${round(near.d)} m from the edge midpoint`),
    } : null,
    carriagewayM: carriageM ? fact(round(carriageM), Q.ESTIMATED, 'measured across the BMA carriageway polygon') : null,
    rowCandidates,
    suggestedRowM: rowCandidates[0] ?? null,
    requiresUserConfirmation: true, // law uses the full ROW between land lines; no source gives it reliably
    plannedRoads: planned.ok ? planned.data.features.map((f) => f.properties) : [],
    sources,
  };
}

const round = (v) => Math.round(v * 10) / 10;
