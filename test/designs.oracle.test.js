// FEAT-08 oracle: independent property checks for buildDesigns (tester T-08).
// Own formulas for area, road plane, gaps and open space. geo/ helpers are used only to measure:
// clip (difference) for "plate inside plot" and segDist for distances.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes } from '../src/engine/envelope.js';
import { buildDesigns } from '../src/engine/designs/index.js';
import { clip } from '../src/engine/geo/clip.js';
import { segDist } from '../src/engine/geo/polygon.js';

const ROWS = [6, 10, 12, 20, 30];
const TYPES = ['condo', 'office', 'hotel'];
const OPEN_PCT = { condo: 30, office: 10, hotel: 10 };
const PARAPET = 1.2, F2F = 3, GROUND = 4.5;
const SETBACK_HIGH = 6, SETBACK_LOW = 1, EPS_M = 0.001, TOL_M2 = 0.01;

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const rotate = (ring, deg) => {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return ring.map(([x, y]) => [x * c - y * s, x * s + y * c]);
};
const circleRing = (n, r) => Array.from({ length: n }, (_, i) => {
  const t = (2 * Math.PI * i) / n;
  return [r * Math.cos(t), r * Math.sin(t)];
});

// Plots. All rings are CCW. Road edge index 0 on every plot.
const PLOTS = [
  { name: 'square 30x30', ring: rect(30, 30), road: [0] },
  { name: 'rectangle 40x60', ring: rect(40, 60), road: [0] },
  { name: 'L-shape', ring: [[0, 0], [40, 0], [40, 20], [20, 20], [20, 60], [0, 60]], road: [0] },
  { name: 'U-shape', ring: [[0, 0], [60, 0], [60, 50], [40, 50], [40, 20], [20, 20], [20, 50], [0, 50]], road: [0] },
  { name: 'triangle', ring: [[0, 0], [50, 0], [15, 45]], road: [0] },
  { name: 'sliver 8 m', ring: rect(8, 60), road: [0] },
  { name: 'near-circle 60 v, 4 ha', ring: circleRing(60, 112.84), road: [0] },
  { name: 'rectangle 40x60 rotated 37', ring: rotate(rect(40, 60), 37), road: [0] },
];

// Own formulas -------------------------------------------------------------
const shoelace = (r) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
};
/** Area of a multipolygon: outer rings minus holes. */
const ownArea = (mp) => mp.reduce((s, [outer, ...holes]) =>
  s + Math.abs(shoelace(outer)) - holes.reduce((h, r) => h + Math.abs(shoelace(r)), 0), 0);

/** Road plane: the longest road edge moved outward by rowM. d = distance from p to that far line, positive on plot side. */
function roadD(ring, roads, rowM, p) {
  const n = ring.length;
  const len = (i) => Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]);
  const e = roads.reduce((b, i) => (len(i) > len(b) ? i : b));
  const [ax, ay] = ring[e], [bx, by] = ring[(e + 1) % n], L = len(e);
  const nx = (by - ay) / L, ny = -(bx - ax) / L; // outward normal of a CCW edge
  return rowM - ((p[0] - ax) * nx + (p[1] - ay) * ny);
}

/** Smallest distance between the plate boundary and the plot segments listed in edgeIdx. */
function minGap(plate, ring, edgeIdx) {
  const n = ring.length, pe = [];
  for (const poly of plate) for (const r of poly) for (let i = 0; i < r.length; i++) pe.push([r[i], r[(i + 1) % r.length]]);
  let m = Infinity;
  for (const [a, b] of pe) for (const e of edgeIdx) {
    const p1 = ring[e], p2 = ring[(e + 1) % n];
    m = Math.min(m, segDist(a, p1, p2), segDist(p1, a, b), segDist(p2, a, b));
  }
  return m;
}

/** Paths of every NaN or Infinity number inside v. */
function nonFinite(v, path = '$', out = []) {
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(path); }
  else if (Array.isArray(v)) v.forEach((x, i) => nonFinite(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) nonFinite(v[k], `${path}.${k}`, out);
  return out;
}

const label = (p, row, type, d) => `${p.name} ROW ${row} ${type} design ${d.key}`;

// Cached build of every combination ----------------------------------------
const cache = new Map();
function build(p, row, type) {
  const key = `${p.name}|${row}|${type}`;
  if (!cache.has(key)) {
    const ctx = { ring: p.ring, roadEdges: p.road, rowM: row, continuous: true, bonusPct: 0,
      type, intent: {}, f2f: F2F, groundF2f: GROUND, parapet: PARAPET };
    const env = buildEnvelopes(ctx);
    cache.set(key, { p, row, type, ctx, env, r: buildDesigns(env, ctx) });
  }
  return cache.get(key);
}
const combos = () => PLOTS.flatMap((p) => ROWS.flatMap((row) => TYPES.map((type) => build(p, row, type))));
const above = (d) => d.floors.filter((f) => f.index >= 0);
const report = (name, fails) =>
  assert.equal(fails.length, 0, `${name}: ${fails.length} failure(s). First 20: ${fails.slice(0, 20).join(' | ')}`);

describe('FEAT-08 oracle: designs (property checks over plots x ROW x type)', () => {
  it('P01 GFA equals the sum of inFar floor areas, stays within gfaMax, far = gfa / A, floor areas are real', () => {
    const fails = [];
    for (const c of combos()) {
      const A = ownArea([[c.p.ring]]);
      for (const d of c.r.designs) {
        const L = label(c.p, c.row, c.type, d), e = c.env[d.regime];
        const sum = d.floors.filter((f) => f.inFar).reduce((s, f) => s + f.area, 0);
        if (Math.abs(sum - d.gfa) > TOL_M2) fails.push(`${L}: gfa ${d.gfa} vs inFar sum ${sum}`);
        if (d.gfa > e.gfaMax + TOL_M2) fails.push(`${L}: gfa ${d.gfa} > gfaMax ${e.gfaMax}`);
        if (Math.abs(d.far - d.gfa / A) > 1e-9) fails.push(`${L}: far ${d.far} vs gfa/A ${d.gfa / A}`);
        for (const f of d.floors) {
          const own = ownArea(f.plate);
          if (Math.abs(own - f.area) > TOL_M2) fails.push(`${L} floor ${f.index}: area ${f.area} vs own ${own}`);
        }
      }
    }
    report('P01 gfa', fails);
  });

  it('P02 road plane: every above-ground plate vertex has 2 d >= z1 + parapet (own d)', () => {
    const fails = [];
    for (const c of combos()) {
      for (const d of c.r.designs) {
        for (const f of above(d)) for (const poly of f.plate) for (const [r] of [poly]) for (const v of r) {
          const dv = roadD(c.p.ring, c.p.road, c.row, v);
          if (!(2 * dv >= f.z1 + PARAPET - 1e-6)) fails.push(`${label(c.p, c.row, c.type, d)} floor ${f.index} vertex ${v.map((x) => x.toFixed(3))}: 2d=${(2 * dv).toFixed(4)} < z1+parapet=${(f.z1 + PARAPET).toFixed(4)}`);
        }
      }
    }
    report('P02 road plane', fails);
  });

  it('P03a high regime: every above-ground plate is 6 m (minus 1 mm) from every plot edge and inside the plot', () => {
    const fails = [];
    let n = 0;
    for (const c of combos()) {
      const all = c.p.ring.map((_, i) => i);
      for (const d of c.r.designs.filter((x) => x.regime === 'high')) {
        n++;
        for (const f of above(d)) {
          const gap = minGap(f.plate, c.p.ring, all);
          if (gap < SETBACK_HIGH - EPS_M) fails.push(`${label(c.p, c.row, c.type, d)} floor ${f.index}: gap ${gap.toFixed(4)} m`);
          const outside = ownArea(clip('difference', f.plate, [[c.p.ring]]));
          if (outside > TOL_M2) fails.push(`${label(c.p, c.row, c.type, d)} floor ${f.index}: ${outside.toFixed(3)} m2 outside plot`);
        }
      }
    }
    assert.ok(n > 0, 'no high-regime design was produced in any case; the check had nothing to test');
    report('P03a high setbacks', fails);
  });

  it('P03b low regime: every above-ground plate is 1 m (minus 1 mm) from every non-road edge and inside the plot', () => {
    const fails = [];
    let n = 0;
    for (const c of combos()) {
      const nonRoad = c.p.ring.map((_, i) => i).filter((i) => !c.p.road.includes(i));
      for (const d of c.r.designs.filter((x) => x.regime === 'low')) {
        n++;
        for (const f of above(d)) {
          const gap = minGap(f.plate, c.p.ring, nonRoad);
          if (gap < SETBACK_LOW - EPS_M) fails.push(`${label(c.p, c.row, c.type, d)} floor ${f.index}: gap ${gap.toFixed(4)} m`);
          const outside = ownArea(clip('difference', f.plate, [[c.p.ring]]));
          if (outside > TOL_M2) fails.push(`${label(c.p, c.row, c.type, d)} floor ${f.index}: ${outside.toFixed(3)} m2 outside plot`);
        }
      }
    }
    assert.ok(n > 0, 'no low-regime design was produced in any case; the check had nothing to test');
    report('P03b low setbacks', fails);
  });

  it('P04 open space: O = A - groundCover >= max(open% x A, 4% x gfa); pervious = O - fireLane >= 50% of O; no fire lane when low', () => {
    const fails = [];
    for (const c of combos()) {
      const A = ownArea([[c.p.ring]]);
      for (const d of c.r.designs) {
        const L = label(c.p, c.row, c.type, d);
        const O = A - d.groundCover;
        const need = Math.max((OPEN_PCT[c.type] / 100) * A, 0.04 * d.gfa);
        if (Math.abs(d.openSpace - O) > TOL_M2) fails.push(`${L}: openSpace ${d.openSpace} vs A - groundCover ${O}`);
        if (Math.abs(ownArea(d.footprint) - d.groundCover) > TOL_M2) fails.push(`${L}: groundCover ${d.groundCover} vs own footprint ${ownArea(d.footprint)}`);
        if (O < need - TOL_M2) fails.push(`${L}: O ${O.toFixed(3)} < required ${need.toFixed(3)}`);
        if (Math.abs(d.pervious - (O - d.fireLane)) > TOL_M2) fails.push(`${L}: pervious ${d.pervious} vs O - fireLane ${O - d.fireLane}`);
        if (d.pervious < 0.5 * O - TOL_M2) fails.push(`${L}: pervious ${d.pervious} < 50% of O ${O}`);
        if (d.regime === 'low' && d.fireLane !== 0) fails.push(`${L}: fireLane ${d.fireLane} in low regime`);
      }
    }
    report('P04 open space', fails);
  });

  it('P05 low regime: heightRoofDeck < 23 m, gfa < 10,000 m2; heightTop = heightRoofDeck + parapet', () => {
    const fails = [];
    for (const c of combos()) {
      for (const d of c.r.designs.filter((x) => x.regime === 'low')) {
        const L = label(c.p, c.row, c.type, d);
        if (!(d.heightRoofDeck < 23)) fails.push(`${L}: heightRoofDeck ${d.heightRoofDeck}`);
        if (!(d.gfa < 10000)) fails.push(`${L}: gfa ${d.gfa}`);
        if (Math.abs(d.heightTop - d.heightRoofDeck - PARAPET) > 1e-9) fails.push(`${L}: heightTop ${d.heightTop}`);
      }
      for (const d of c.r.designs.filter((x) => x.regime === 'high')) {
        const L = label(c.p, c.row, c.type, d);
        if (Math.abs(d.heightTop - d.heightRoofDeck - PARAPET) > 1e-9) fails.push(`${L}: heightTop ${d.heightTop}`);
      }
    }
    report('P05 low height and gfa', fails);
  });

  it('P06 floors: contiguous in z from 0; basements z < 0, inFar false, use basement; parking provided 0..required', () => {
    const fails = [];
    for (const c of combos()) {
      for (const d of c.r.designs) {
        const L = label(c.p, c.row, c.type, d), up = above(d), bs = d.floors.filter((f) => f.index < 0);
        if (!up.length) { fails.push(`${L}: no above-ground floor`); continue; }
        if (up[0].z0 !== 0) fails.push(`${L}: floor 0 z0 = ${up[0].z0}`);
        up.forEach((f, k) => {
          if (f.index !== k) fails.push(`${L}: floor index ${f.index} at position ${k}`);
          if (k > 0 && Math.abs(f.z0 - up[k - 1].z1) > 1e-9) fails.push(`${L}: floor ${f.index} z0 ${f.z0} != previous z1 ${up[k - 1].z1}`);
          if (!(f.z1 > f.z0)) fails.push(`${L}: floor ${f.index} has no height`);
          if (f.inFar !== true) fails.push(`${L}: above-ground floor ${f.index} inFar ${f.inFar}`);
          if (f.use === 'basement') fails.push(`${L}: above-ground floor ${f.index} uses basement`);
        });
        if (Math.abs(d.heightRoofDeck - up[up.length - 1].z1) > 1e-9) fails.push(`${L}: heightRoofDeck ${d.heightRoofDeck} != top z1`);
        bs.sort((x, y) => y.z1 - x.z1);
        bs.forEach((f, k) => {
          if (!(f.z0 < 0 && f.z1 <= 1e-9)) fails.push(`${L}: basement ${f.index} z ${f.z0}..${f.z1}`);
          if (f.inFar !== false || f.use !== 'basement') fails.push(`${L}: basement ${f.index} inFar ${f.inFar} use ${f.use}`);
          if (k === 0 && Math.abs(f.z1) > 1e-9) fails.push(`${L}: top basement z1 ${f.z1} is not 0`);
          if (k > 0 && Math.abs(f.z1 - bs[k - 1].z0) > 1e-9) fails.push(`${L}: basement ${f.index} gap to level above`);
        });
        if (d.parkingProvided < 0) fails.push(`${L}: parkingProvided ${d.parkingProvided} < 0`);
        if (d.parkingProvided > d.parkingRequired) fails.push(`${L}: provided ${d.parkingProvided} > required ${d.parkingRequired}`);
      }
    }
    report('P06 floors, basement, parking', fails);
  });

  it('P07 no NaN or Infinity in any numeric field of any design', () => {
    const fails = [];
    for (const c of combos()) for (const d of c.r.designs) {
      for (const path of nonFinite(d)) fails.push(`${label(c.p, c.row, c.type, d)} at ${path}`);
    }
    report('P07 finite numbers', fails);
  });

  it('P08 rotation: 40x60 and the same plot rotated 37 deg give GFA within 1% for every ROW and type', () => {
    const fails = [];
    const plain = PLOTS.find((p) => p.name === 'rectangle 40x60'), turned = PLOTS.find((p) => p.name.endsWith('rotated 37'));
    for (const row of ROWS) for (const type of TYPES) {
      const a = build(plain, row, type).r.designs, b = build(turned, row, type).r.designs;
      const ka = a.map((d) => d.key).join(), kb = b.map((d) => d.key).join();
      if (ka !== kb) { fails.push(`ROW ${row} ${type}: designs [${ka}] vs rotated [${kb}]`); continue; }
      for (const da of a) {
        const db = b.find((x) => x.key === da.key);
        if (Math.abs(da.gfa - db.gfa) > 0.01 * da.gfa + TOL_M2) fails.push(`ROW ${row} ${type} ${da.key}: gfa ${da.gfa.toFixed(2)} vs rotated ${db.gfa.toFixed(2)}`);
        if (da.floors.length !== db.floors.length) console.log(`NOTE floor count ROW ${row} ${type} ${da.key}: ${da.floors.length} vs rotated ${db.floors.length}`);
      }
    }
    report('P08 rotation invariance', fails);
  });

  it('P09 junk input never throws and returns arrays, with finite numbers', () => {
    const ok = { ring: rect(40, 60), roadEdges: [0], rowM: 12, continuous: true, bonusPct: 0, f2f: 3, groundF2f: 4.5, parapet: 1.2, type: 'condo', intent: {} };
    const junk = {
      'ring with NaN': { ...ok, ring: [[0, 0], [NaN, 0], [40, 60], [0, 60]] },
      'empty roadEdges': { ...ok, roadEdges: [] },
      'rowM 0': { ...ok, rowM: 0 },
      'mix {}': { ...ok, intent: { mix: {} } },
      "type 'x'": { ...ok, type: 'x' },
    };
    const fails = [];
    for (const [name, ctx] of Object.entries(junk)) {
      try {
        const r = buildDesigns(buildEnvelopes(ctx), ctx);
        if (!Array.isArray(r.designs) || !Array.isArray(r.warnings)) fails.push(`${name}: bad shape`);
        for (const path of nonFinite(r.designs)) fails.push(`${name}: non-finite at ${path}`);
      } catch (err) {
        fails.push(`${name}: threw ${err && err.message}`);
      }
    }
    report('P09 junk input', fails);
  });

  it('P10 timing: median of 5 runs per plot (ROW 12, condo). Logs only, asserts nothing about time', () => {
    const rows = [];
    for (const p of PLOTS) {
      const ctx = { ring: p.ring, roadEdges: p.road, rowM: 12, continuous: true, bonusPct: 0, type: 'condo', intent: {}, f2f: F2F, groundF2f: GROUND, parapet: PARAPET };
      const ms = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        buildDesigns(buildEnvelopes(ctx), ctx);
        ms.push(performance.now() - t0);
      }
      ms.sort((x, y) => x - y);
      rows.push(`TIMING | ${p.name} | ${p.ring.length} vertices | median ${ms[2].toFixed(1)} ms | min ${ms[0].toFixed(1)} | max ${ms[4].toFixed(1)}`);
    }
    for (const r of rows) console.log(r);
  });
});
