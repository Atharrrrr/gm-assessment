// FEAT-09 oracle: independent property tests for checkDesign, checkAll and floorTable (tester T-09).
// Own formulas only. Failing tests are kept on purpose: do not weaken them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes } from '../src/engine/envelope.js';
import { buildDesigns } from '../src/engine/designs/index.js';
import { checkDesign, checkAll } from '../src/engine/designs/check.js';
import { floorTable } from '../src/engine/designs/table.js';

const ROWS = [6, 10, 12, 20, 30];
const TYPES = ['condo', 'office', 'hotel'];
const PARAPET = 1.2, F2F = 3, GROUND = 4.5;
const ACC_TOL = 0.5; // m2, from the FEAT-09 spec

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const rotate = (ring, deg) => {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return ring.map(([x, y]) => [x * c - y * s, x * s + y * c]);
};
const circleRing = (n, r) => Array.from({ length: n }, (_, i) => {
  const t = (2 * Math.PI * i) / n;
  return [r * Math.cos(t), r * Math.sin(t)];
});

// 8 plots. Road edge index 0 on every plot. All rings are CCW.
const PLOTS = [
  { name: 'square 30x30', ring: rect(30, 30), road: [0] },
  { name: 'rectangle 40x60', ring: rect(40, 60), road: [0] },
  { name: 'L-shape', ring: [[0, 0], [40, 0], [40, 20], [20, 20], [20, 60], [0, 60]], road: [0] },
  { name: 'U-shape', ring: [[0, 0], [60, 0], [60, 50], [40, 50], [40, 20], [20, 20], [20, 50], [0, 50]], road: [0] },
  { name: 'triangle', ring: [[0, 0], [50, 0], [15, 45]], road: [0] },
  { name: 'near-circle 4 ha', ring: circleRing(60, 112.84), road: [0] },
  { name: 'rectangle 40x60 rotated 37', ring: rotate(rect(40, 60), 37), road: [0] },
  { name: 'rectangle 25x50', ring: rect(25, 50), road: [0] },
];

const ctxFor = (p, row, type) => ({ ring: p.ring, roadEdges: p.road, rowM: row, continuous: true, bonusPct: 0,
  type, intent: {}, f2f: F2F, groundF2f: GROUND, parapet: PARAPET });

// Build and check every combination once. Designs are checked with checkAll (the real pipeline step).
const cache = new Map();
function build(p, row, type) {
  const key = `${p.name}|${row}|${type}`;
  if (!cache.has(key)) {
    const ctx = ctxFor(p, row, type);
    const env = buildEnvelopes(ctx);
    const { designs } = buildDesigns(env, ctx);
    checkAll(designs, env, ctx);
    cache.set(key, { p, row, type, ctx, env, designs });
  }
  return cache.get(key);
}
const combos = () => PLOTS.flatMap((p) => ROWS.flatMap((row) => TYPES.map((type) => build(p, row, type))));
const label = (c, d) => `${c.p.name} | ROW ${c.row} | ${c.type} | design ${d.key} (${d.regime})`;
const report = (name, fails) => {
  if (fails.length) console.log(`${name} FAILURES (${fails.length}):\n  ${fails.join('\n  ')}`);
  assert.equal(fails.length, 0, `${name}: ${fails.length} failure(s); see the list above`);
};
const fmt = (r) => `"${r.label}" | measured ${r.measured} | op ${r.op} | limit ${r.limit} | where: ${r.where ?? '-'}`;

/** Field problems of one check row (empty array = fine). */
function fieldProblems(r) {
  const out = [];
  if (!Number.isFinite(r.measured)) out.push(`measured ${r.measured}`);
  if (!Number.isFinite(r.limit)) out.push(`limit ${r.limit}`);
  if (!['<=', '>=', '=='].includes(r.op)) out.push(`op ${r.op}`);
  if (!(r.pass === true || r.pass === false || r.pass === 'info')) out.push(`pass ${r.pass}`);
  if (typeof r.label !== 'string' || r.label.trim() === '') out.push('label empty');
  else if (/undefined|NaN/.test(r.label)) out.push(`label has undefined/NaN: "${r.label}"`);
  if (r.where !== undefined && /undefined|NaN/.test(String(r.where))) out.push(`where has undefined/NaN: "${r.where}"`);
  return out;
}

describe('FEAT-09 oracle: check and table (property tests)', () => {
  it('S1 soundness: no check fails, except a parking row on a design with PARKING_SHORT', () => {
    const fails = [];
    let designs = 0, rows = 0;
    for (const c of combos()) {
      for (const d of c.designs) {
        designs++;
        const short = d.notes.some((n) => n.code === 'PARKING_SHORT');
        for (const r of d.checks) {
          rows++;
          if (r.pass !== false) continue;
          if (short && r.ruleId.startsWith('R-PARK-')) continue;
          fails.push(`${label(c, d)} | row ${r.ruleId} | ${fmt(r)}`);
        }
      }
    }
    assert.ok(designs > 0 && rows > 0, 'no designs were produced; the test had nothing to check');
    console.log(`S1: ${designs} designs, ${rows} check rows`);
    report('S1 soundness', fails);
  });

  it('C1 completeness: each design has R-FAR, R-PLANE, R-PERV, R-FA-DEF, an open-space row and a setback row', () => {
    const fails = [];
    for (const c of combos()) {
      for (const d of c.designs) {
        const ids = new Set(d.checks.map((r) => r.ruleId));
        for (const need of ['R-FAR', 'R-PLANE', 'R-PERV', 'R-FA-DEF']) if (!ids.has(need)) fails.push(`${label(c, d)} | missing ${need}`);
        if (!['R-OPEN-LR', 'R-OPEN-HR', 'R-OSR'].some((x) => ids.has(x))) fails.push(`${label(c, d)} | missing open-space row`);
        if (!['R-SB-ROAD', 'R-CLEAR', 'R-SB-HR'].some((x) => ids.has(x))) fails.push(`${label(c, d)} | missing setback row`);
      }
    }
    report('C1 completeness', fails);
  });

  // Sensitivity: each break must be caught by at least one failing row.
  const MUTATIONS = {
    'plate x scaled by 1.3': (d) => {
      for (const f of d.floors) f.plate = f.plate.map((poly) => poly.map((ring) => ring.map(([x, y]) => [x * 1.3, y])));
    },
    // Lead (06 Dec): 50 m was not enough for slim, set-back towers far under the road plane; 1,000 m always breaks the plane or the regime.
    'every z raised by 1,000 m (floor z0/z1, heightRoofDeck, heightTop)': (d) => {
      for (const f of d.floors) { f.z0 += 1000; f.z1 += 1000; }
      d.heightRoofDeck += 1000; d.heightTop += 1000;
    },
    'one floor area +500 m2, plate unchanged': (d) => {
      d.floors.find((f) => f.index >= 0).area += 500;
    },
  };
  for (const [name, mutate] of Object.entries(MUTATIONS)) {
    it(`X sensitivity: break "${name}" is caught on every design`, () => {
      const fails = [];
      let n = 0;
      for (const c of combos()) {
        for (const d of c.designs) {
          n++;
          const copy = structuredClone(d);
          mutate(copy);
          const checks = checkDesign(copy, c.env, c.ctx);
          const bad = checks.filter((r) => r.pass === false);
          if (!bad.length) { fails.push(`${label(c, d)} | no failing row after break`); continue; }
          if (name.startsWith('one floor area') && !bad.some((r) => r.ruleId === 'R-FA-DEF')) {
            fails.push(`${label(c, d)} | area break: no R-FA-DEF row failed (failing: ${bad.map((r) => r.ruleId).join(', ')})`);
          }
          if (!bad.some((r) => r.label && (r.where || r.label))) fails.push(`${label(c, d)} | failing rows have no label`);
        }
      }
      assert.ok(n > 0);
      report(`X sensitivity "${name}"`, fails);
    });
  }

  it('F1 field types: measured and limit are finite; op, pass and label are valid', () => {
    const fails = [];
    for (const c of combos()) {
      for (const d of c.designs) for (const r of d.checks) {
        for (const p of fieldProblems(r)) fails.push(`${label(c, d)} | ${r.ruleId} | ${p} | ${fmt(r)}`);
      }
    }
    report('F1 field types', fails);
  });

  it('T1 floorTable: sum of inFar row totals equals design.gfa within 0.5 m2', () => {
    const fails = [];
    for (const c of combos()) for (const d of c.designs) {
      const { rows } = floorTable(d);
      const sum = rows.filter((r) => r.inFar).reduce((s, r) => s + r.total, 0);
      if (Math.abs(sum - d.gfa) > ACC_TOL) fails.push(`${label(c, d)} | table inFar sum ${sum.toFixed(3)} vs gfa ${d.gfa.toFixed(3)}`);
    }
    report('T1 table gfa', fails);
  });

  it('T2 floorTable: row counts add up to the number of floors (above ground and basement)', () => {
    const fails = [];
    for (const c of combos()) for (const d of c.designs) {
      const { rows } = floorTable(d);
      const up = d.floors.filter((f) => f.index >= 0).length, down = d.floors.filter((f) => f.index < 0).length;
      const rowUp = rows.filter((r) => r.inFar).reduce((s, r) => s + r.count, 0);
      const rowDown = rows.filter((r) => !r.inFar).reduce((s, r) => s + r.count, 0);
      if (rowUp !== up) fails.push(`${label(c, d)} | above-ground rows count ${rowUp} vs floors ${up}`);
      if (rowDown !== down) fails.push(`${label(c, d)} | basement rows count ${rowDown} vs floors ${down}`);
    }
    report('T2 table counts', fails);
  });

  it('T3 floorTable: basement rows have inFar false (and above-ground rows have inFar true)', () => {
    const fails = [];
    for (const c of combos()) for (const d of c.designs) {
      for (const r of floorTable(d).rows) {
        const isBasement = r.label.startsWith('Basement') || r.use === 'basement';
        if (isBasement && r.inFar !== false) fails.push(`${label(c, d)} | basement row "${r.label}" inFar ${r.inFar}`);
        if (!isBasement && r.inFar !== true) fails.push(`${label(c, d)} | above-ground row "${r.label}" inFar ${r.inFar}`);
      }
    }
    report('T3 table basement flags', fails);
  });

  it('T4 floorTable: rows ordered by z (above ground rises; basement rows go down; no above-ground row after a basement row)', () => {
    const fails = [];
    for (const c of combos()) for (const d of c.designs) {
      const rows = floorTable(d).rows;
      let seenBelow = false;
      rows.forEach((r, i) => {
        const below = r.inFar === false;
        if (below) seenBelow = true;
        else if (seenBelow) fails.push(`${label(c, d)} | above-ground row "${r.label}" comes after a basement row`);
        if (i === 0) return;
        const p = rows[i - 1];
        if (!below && p.inFar && r.z0 < p.z0 - 1e-9) fails.push(`${label(c, d)} | row "${r.label}" z0 ${r.z0} below previous ${p.z0}`);
        if (below && p.inFar === false && r.z1 > p.z1 + 1e-9) fails.push(`${label(c, d)} | basement row "${r.label}" z1 ${r.z1} above previous ${p.z1}`);
      });
    }
    report('T4 table z order', fails);
  });

  it('J1 junk input: checkDesign, checkAll and floorTable never throw and return arrays', () => {
    const good = combos()[0].designs[0], env = combos()[0].env, ctx = combos()[0].ctx;
    const cases = [
      ['design null', () => checkDesign(null, {}, {})],
      ['design {}', () => checkDesign({}, {}, {})],
      ['floors null', () => checkDesign({ ...good, floors: null }, env, ctx)],
      ['env null', () => checkDesign(good, null, ctx)],
      ['ctx null', () => checkDesign(good, env, null)],
      ['all null', () => checkDesign(null, null, null)],
      ['checkAll null', () => checkAll(null, null, null)],
      ['checkAll [null, {}]', () => checkAll([null, {}], null, null)],
      ['floorTable null', () => floorTable(null)],
      ['floorTable {}', () => floorTable({})],
      ['floorTable floors null', () => floorTable({ floors: null })],
    ];
    const fails = [];
    for (const [name, fn] of cases) {
      try {
        const out = fn();
        if (name.startsWith('floorTable')) { if (!out || !Array.isArray(out.rows)) fails.push(`${name}: no rows array`); }
        else if (name.startsWith('checkAll')) { if (!Array.isArray(out)) fails.push(`${name}: result is not an array`); } // checkAll returns the designs
        else if (!Array.isArray(out)) fails.push(`${name}: result is not an array`);
        else for (const r of out) for (const p of fieldProblems(r)) fails.push(`${name} | ${p}`);
      } catch (e) {
        fails.push(`${name} threw: ${e && e.message}`);
      }
    }
    report('J1 junk input', fails);
  });

  it('J2 junk input: a floor with NaN area and null plate gives no NaN or undefined labels', () => {
    const c = combos()[0];
    const d = structuredClone(c.designs[0]);
    d.floors = [{ index: 0, z0: 0, z1: 3, plate: null, area: NaN, use: 'lobby', inFar: true }];
    const rows = checkDesign(d, c.env, c.ctx);
    const fails = [];
    for (const r of rows) for (const p of fieldProblems(r)) fails.push(`${r.ruleId} | ${p}`);
    report('J2 bad floor values', fails);
  });

  it('P1 timing (logs only): median checkAll time per plot, ROW 12, condo', () => {
    const lines = ['| plot | designs | median ms (5 runs) |', '|---|---|---|'];
    for (const p of PLOTS) {
      const ctx = ctxFor(p, 12, 'condo');
      const env = buildEnvelopes(ctx);
      const times = [];
      let n = 0;
      for (let k = 0; k < 6; k++) {
        const { designs } = buildDesigns(env, ctx);
        n = designs.length;
        const t0 = performance.now();
        checkAll(designs, env, ctx);
        const dt = performance.now() - t0;
        if (k > 0) times.push(dt); // first run is a warm-up
      }
      times.sort((a, b) => a - b);
      lines.push(`| ${p.name} | ${n} | ${times[Math.floor(times.length / 2)].toFixed(2)} |`);
    }
    console.log(`TIMING\n${lines.join('\n')}`);
  });
});
