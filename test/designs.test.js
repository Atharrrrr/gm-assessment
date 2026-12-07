// FEAT-08: design generators A (terraced) and B (slender tower), planning file 04 section 10.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnvelopes } from '../src/engine/envelope.js';
import { buildDesigns } from '../src/engine/designs/index.js';
import { clip } from '../src/engine/geo/clip.js';
import { multiArea } from '../src/engine/geo/polygon.js';
import { checkAll } from '../src/engine/designs/check.js';
import { fireLane, UNIT_M2, NET_RATIO, HOTEL_ROOM_M2 } from '../src/engine/designs/shared.js';
import { openSpace } from '../src/engine/rules/applicable.js';

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const base = (o = {}) => ({ ring: rect(40, 60), roadEdges: [0], rowM: 12, continuous: true, bonusPct: 0, f2f: 3, groundF2f: 4.5, parapet: 1.2, ...o });
const make = (o = {}, intent = {}, type = 'condo') => { const c = base(o); return buildDesigns(buildEnvelopes(c), { ...c, type, intent }); };
const above = (d) => d.floors.filter((f) => f.index >= 0);
const get = (r, key) => r.designs.find((d) => d.key === key);
/** 60 vertices, near-circle of 4 ha; the first gap is wide so edge 0 is a 29 m road frontage. */
const circle = () => Array.from({ length: 60 }, (_, i) => { const t = i === 0 ? 0 : (15 + (i - 1) * (345 / 59)) * Math.PI / 180; return [113.1 * Math.cos(t), 113.1 * Math.sin(t)]; });


describe('FEAT-08 designs', () => {
  it('40 x 60 plot, ROW 12: A and B exist and obey the limits', () => {
    const c = base(), env = buildEnvelopes(c), r = buildDesigns(env, { ...c, type: 'condo', intent: {} });
    assert.deepEqual(r.warnings, []);
    assert.deepEqual(r.designs.map((d) => d.key), ['A', 'B', 'C']);
    const A = 2400;
    for (const d of r.designs) {
      const e = env[d.regime];
      assert.ok(d.gfa <= e.gfaMax + 1e-6, `${d.key} gfa ${d.gfa} > ${e.gfaMax}`);
      assert.ok(d.far <= 8 * 1.2 + 1e-9);
      assert.ok(Math.abs(d.far - d.gfa / A) < 1e-9);
      for (const f of above(d)) {
        
        assert.ok(Math.abs(f.area - multiArea(f.plate)) < 1e-6);
      }
      assert.ok(d.openSpace >= openSpace('condo', A, d.gfa).requiredM2 - 1e-6);
      assert.ok(Math.abs(d.openRequired - openSpace('condo', A, d.gfa).requiredM2) < 1e-9);
      assert.ok(d.pervious >= 0.5 * d.openSpace - 1e-6);
      assert.equal(d.floors[0].use, 'lobby');
      assert.equal(d.heightRoofDeck, above(d).at(-1).z1);
      assert.ok(Math.abs(d.heightTop - d.heightRoofDeck - 1.2) < 1e-9);
      assert.ok(d.notes.length >= 4 && d.checks.length === 0 && d.plans.length === 0);
      assert.ok(Math.abs(d.groundCover - multiArea(d.footprint)) < 1e-6);
    }
  });

  it('40 x 60, ROW 12: a design reaches the floor area limit; every floor obeys the plane and its band', () => {
    const c = base(), env = buildEnvelopes(c), r = buildDesigns(env, { ...c, type: 'condo', intent: {} });
    const e = env.high;
    assert.ok(r.designs.some((d) => d.gfa >= 0.95 * e.gfaMax), 'no design reaches 95% of gfaMax');
    for (const d of r.designs) {
      const e = env[d.regime]; // C may fall back to the low regime (twin towers need a wider fire lane)
      assert.ok(d.gfa <= e.gfaMax + 1e-6);
      const ps = e.solids.filter((x) => x.band === 0).map((x) => x.poly), region = clip('union', ps[0], ...ps.slice(1));
      for (const f of above(d)) {
        for (const poly of f.plate) for (const ring of poly) for (const [x, y] of ring)
          assert.ok(2 * (e.plane.nx * x + e.plane.ny * y + e.plane.c) >= f.z1 + 1.2 - 1e-6, `${d.key} floor ${f.index} breaks the plane`);
        assert.ok(multiArea(clip('difference', f.plate, region)) < 1e-3, `${d.key} floor ${f.index} leaves its band`);
      }
    }
  });

  it('small plot 20 x 25, ROW 8: low regime, no fire lane', () => {
    const r = make({ ring: rect(20, 25), rowM: 8, continuous: false });
    const a = get(r, 'A');
    assert.equal(a.regime, 'low');
    assert.equal(a.fireLane, 0);
    assert.ok(a.pervious >= 0.5 * a.openSpace - 1e-6);
  });

  it('80 x 100 plot, ROW 30: high regime, fire lane counted, pervious holds', () => {
    const r = make({ ring: rect(80, 100), rowM: 30 });
    const a = get(r, 'A');
    assert.equal(a.regime, 'high');
    assert.ok(a.fireLane > 0);
    assert.ok(Math.abs(a.pervious - (a.openSpace - a.fireLane)) < 1e-6);
    assert.ok(a.pervious >= 0.5 * a.openSpace - 1e-6);
    assert.ok(get(r, 'B').fireLane > 0);
  });

  it('setbacks remove everything: no designs, a warning, no throw', () => {
    const r = make({ ring: rect(5, 5), rowM: 8, continuous: false });
    assert.deepEqual(r.designs, []);
    assert.ok(r.warnings.length > 0);
  });

  it('junk input: defaults and warnings, never a throw', () => {
    assert.doesNotThrow(() => buildDesigns(null, null));
    assert.ok(buildDesigns(null, base()).warnings.length > 0);
    const c = base(), env = buildEnvelopes(c);
    const r = buildDesigns(env, { ...c, type: 'castle', intent: { mix: { studio: 30, one: 30, two: 30 }, parking: 'roof', floors: 2.5 } });
    assert.deepEqual(r.warnings.map((w) => w.code).sort(), ['BAD_FLOORS', 'BAD_MIX', 'BAD_PARKING', 'BAD_TYPE']);
    const a = get(r, 'A');
    assert.ok(a.mix && a.units > 0 && a.basementLevels > 0);
    assert.ok(a.mix.one > a.mix.studio && a.mix.studio > a.mix.two, 'the 20 / 50 / 30 mix gives 38 m2 units the most');
    assert.ok(get(r, 'B'));
    assert.ok(buildDesigns(env, { ...c, ring: [[0, 0]] }).warnings.some((w) => w.code === 'BAD_RING'));
  });

  it('intent.floors caps the floors', () => {
    const r = make({}, { floors: 3 });
    for (const d of r.designs) assert.ok(above(d).length <= 3, `${d.key} has ${above(d).length}`);
    assert.equal(above(get(r, 'B')).length, 3);
  });

  it('parking: none gives no basement, condo needs cars', () => {
    const none = get(make({}, { parking: 'none' }), 'A');
    assert.equal(none.basementLevels, 0);
    assert.equal(none.parkingProvided, 0);
    assert.ok(none.parkingRequired > 0);
    const a = get(make(), 'A');
    assert.ok(a.parkingRequired > 0 && a.basementLevels > 0);
    const bs = a.floors.filter((f) => f.use === 'basement');
    assert.equal(bs.length, a.basementLevels);
    assert.ok(bs.every((f) => !f.inFar && f.z1 <= 0 && f.index < 0));
    assert.ok(Math.abs(a.gfa - a.floors.filter((f) => f.inFar).reduce((s, f) => s + f.area, 0)) < 1e-6);
    assert.ok(a.parkingProvided <= a.parkingRequired);
  });

  it('basements: a tall building keeps 6 m below ground too, and the planted half of the open space has no basement under it', () => {
    for (const o of [{}, { ring: rect(80, 100), rowM: 30 }, { ring: rect(60, 60).map(([x, y]) => [x + y * 0.3, y]), rowM: 16 }]) {
      const c = base(o), ring = /** @type {any} */ (c.ring);
      for (const type of ['condo', 'office', 'hotel']) for (const d of make(o, {}, type).designs) {
        const A = multiArea([[ring]]);
        for (const f of d.floors.filter((x) => x.index < 0)) {
          const need = d.regime === 'high' ? 6 : 1;
          for (const [x, y] of f.plate.flat(2)) ring.forEach(([ax, ay], i) => {
            const [bx, by] = ring[(i + 1) % ring.length], off = Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay);
            assert.ok(off >= need - 0.01, `${type} ${d.key} basement ${-f.index}: ${off} m from side ${i}`);
          });
          assert.ok(f.area <= A - 0.5 * d.openSpace + 0.01, `${type} ${d.key}: basement under the planted half`);
        }
      }
    }
  });

  it('five basement levels may fall short: reported, not hidden', () => {
    const a = get(make({ ring: rect(80, 100), rowM: 30 }), 'A');
    assert.ok(a.basementLevels <= 5);
    if (a.basementLevels === 5 && a.parkingProvided < a.parkingRequired) assert.ok(a.notes.some((n) => n.code === 'PARKING_SHORT'));
  });

  it('office and hotel: units and rooms', () => {
    assert.equal(get(make({}, {}, 'office'), 'A').units, 0);
    const h = get(make({}, {}, 'hotel'), 'A');
    assert.ok(h.rooms > 0 && h.units === h.rooms && h.floors[1].use === 'hotel');
  });

  it('speed: 4 ha near-circle at ROW 12 and ROW 40, L shape at ROW 12 (min of 5 runs, loose limits)', () => {
    const L = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 60], [0, 60]];
    for (const [name, ring, rowM, limit] of [['4 ha, ROW 12', circle(), 12, 150], ['4 ha, ROW 40', circle(), 40, 150], ['L, ROW 12 (high fails, low fallback)', L, 12, 200]]) {
      const c = base({ ring, rowM }), env = buildEnvelopes(c), ctx = { ...c, type: 'condo', intent: {} };
      buildDesigns(env, ctx); // warm the JIT
      const times = [];
      for (let i = 0; i < 5; i++) { const t = performance.now(); buildDesigns(env, ctx); times.push(performance.now() - t); }
      times.sort((a, b) => a - b);
      console.log(`designs ${name}: median ${times[2].toFixed(1)} ms, min ${times[0].toFixed(1)} ms`);
      // Loose by default (3×) so a busy machine does not fail the suite; PERF=1 asserts the real limits.
      assert.ok(times[0] < limit * (process.env.PERF ? 1 : 3), `${name}: min ${times[0]} ms`);
    }
  });

  it('L shape and triangle: designs obey the limits, low regime stays under 23 m and 10,000 m2', () => {
    const L = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 60], [0, 60]], tri = [[0, 0], [50, 0], [15, 45]];
    for (const [ring, rowM] of [[L, 6], [tri, 6], [tri, 12]]) {
      const c = base({ ring, rowM }), env = buildEnvelopes(c), r = buildDesigns(env, { ...c, type: 'condo', intent: {} });
      assert.ok(r.designs.length > 0, `no design for ${ring.length} vertices, ROW ${rowM}`);
      for (const d of r.designs) {
        assert.ok(d.gfa <= env[d.regime].gfaMax + 1e-6);
        if (d.regime === 'low') assert.ok(d.heightRoofDeck < 23 && d.gfa < 10000);
        assert.ok(d.pervious >= 0.5 * d.openSpace - 1e-6);
      }
    }
  });

  it('notes: no PARKING_SHORT when parking is none; text of the basement note', () => {
    const r = make({}, { parking: 'none' });
    for (const d of r.designs) {
      assert.ok(!d.notes.some((n) => n.code === 'PARKING_SHORT'));
      assert.match(d.notes.find((n) => n.code === 'BASEMENT_NOT_IN_FAR').text, /^Assumption: basement parking is not counted in floor area \(FAR\)\.$/);
    }
  });

  it('bad floor heights fall back to the envelope defaults with a warning', () => {
    const r = make({ f2f: -3, parapet: -1 });
    assert.ok(r.warnings.some((w) => w.code === 'BAD_ASSUMPTION'));
    assert.ok(r.designs.length > 0);
  });

  it('L shape at ROW 12: the tall building does not fit, so a low-rise design is shown with a note; 30 x 30 B too', () => {
    const r = make({ ring: [[0, 0], [40, 0], [40, 20], [20, 20], [20, 60], [0, 60]], rowM: 12 });
    const a = get(r, 'A');
    assert.equal(get(make({ ring: rect(30, 30), rowM: 12 }), 'B').regime, 'low');
    assert.ok(a && a.regime === 'low' && a.heightRoofDeck < 23 && a.fireLane === 0);
    assert.ok(a.notes.some((n) => n.code === 'HIGH_RISE_DOES_NOT_FIT'));
    assert.ok(!r.warnings.some((w) => w.code === 'NO_DESIGN_A'));
  });

  it('use cap: office at ROW 10 stays within 10,000 m2, hotel at ROW 8 within 80 rooms, a station near lifts the cap', () => {
    for (const d of make({ rowM: 10 }, {}, 'office').designs) {
      assert.ok(d.gfa <= 10000 && d.notes.some((n) => n.code === 'USE_CAP' && /10,000 m²/.test(n.text)), d.key);
    }
    const hotel = make({ rowM: 8 }, {}, 'hotel');
    assert.ok(hotel.designs.length > 0);
    for (const d of hotel.designs) assert.ok(d.rooms <= 80 && d.notes.some((n) => n.code === 'USE_CAP' && /80 rooms/.test(n.text)), d.key);
    const near = buildDesigns(buildEnvelopes(base({ rowM: 10 })), { ...base({ rowM: 10 }), type: 'office', intent: {}, nearStationM: 300 });
    assert.ok(near.designs.some((d) => d.gfa > 10000) && near.designs.every((d) => !d.notes.some((n) => n.code === 'USE_CAP')));
  });

  it('shared constants are exported', () => {
    assert.deepEqual(UNIT_M2, { studio: 28, one: 38, two: 62 });
    assert.equal(NET_RATIO, 0.75);
    assert.equal(HOTEL_ROOM_M2, 34);
  });

  it('triangle at ROW 10: the fire lane is measured correctly (not the whole open space)', () => {
    const a = get(make({ ring: [[0, 0], [80, 0], [24, 72]], rowM: 10 }), 'A'); // FEAT-32: on a smaller triangle the 6 m lane leaves too small a floor, so the design stays under 23 m
    assert.equal(a.regime, 'high');
    assert.ok(a.fireLane > 0 && a.fireLane < 0.6 * a.openSpace, `lane ${a.fireLane} open ${a.openSpace}`);
    // the shared helper on the real footprint (133 vertices) used to return the whole open space
    const lane = fireLane(a.footprint, [[[[0, 0], [80, 0], [24, 72]]]]);
    assert.ok(lane > 300 && lane < 0.6 * a.openSpace, `footprint lane ${lane}`);
  });

  it('demo plot at ROW 30: B is a slimmer tower with more open ground, and every check passes', () => {
    const typical = (d) => { const m = new Map(); for (const f of above(d)) m.set(Math.round(f.area), (m.get(Math.round(f.area)) || 0) + 1); return [...m].sort((p, q) => q[1] - p[1])[0][0]; };
    for (const ring of [rect(40, 60), rect(60, 40)]) {
      const c = base({ ring, rowM: 30 }), env = buildEnvelopes(c), ctx = { ...c, type: 'condo', intent: {} };
      const r = buildDesigns(env, ctx), a = get(r, 'A'), b = get(r, 'B');
      assert.ok(typical(b) <= 0.65 * typical(a), `B plate ${typical(b)} vs A ${typical(a)}`);
      assert.ok(b.openSpace > a.openSpace);
      assert.ok(b.notes.some((n) => n.code === 'B_SLIM') && !a.notes.some((n) => n.code === 'B_SLIM'));
      for (const d of checkAll(r.designs, env, ctx)) assert.ok(d.checks.every((x) => x.pass !== false), `${d.key}: ${d.checks.filter((x) => x.pass === false).map((x) => x.ruleId)}`);
    }
  });
});
