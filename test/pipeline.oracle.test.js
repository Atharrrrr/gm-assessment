// FEAT-10 independent oracle checks (T-10): compute, store, URL hash, live loop and view-model.
// Geometry is converted here with our own constants (1 deg lat = 110,574 m; 1 deg lng = 111,320 m x cos(lat)).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../src/engine/index.js';
import { createStore, initial, toInputs, toHash, fromHash } from '../src/state/store.js';
import { startLive } from '../src/state/live.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { engineClient } from '../src/worker/client.js';

const LAT0 = 13.72, LNG0 = 100.58;
const DEG = Math.PI / 180;
/** Local metres (x east, y north) to lng/lat, with our own constants. */
const ll = ([x, y]) => [LNG0 + x / (111320 * Math.cos(LAT0 * DEG)), LAT0 + y / 110574];
const shoelace = (pts) => Math.abs(pts.reduce((s, p, i) => {
  const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;
const rot = (pts, deg) => pts.map(([x, y]) => [x * Math.cos(deg * DEG) - y * Math.sin(deg * DEG), x * Math.sin(deg * DEG) + y * Math.cos(deg * DEG)]);
const R_CIRCLE = Math.sqrt(40000 / Math.PI); // 4 ha
const CIRCLE = Array.from({ length: 60 }, (_, i) => [R_CIRCLE * Math.cos(2 * Math.PI * i / 60), R_CIRCLE * Math.sin(2 * Math.PI * i / 60)]);
const RECT = [[-30, -20], [30, -20], [30, 20], [-30, 20]];                 // 40 x 60 (road on the south side = edge 0)
const PLOTS = {
  rect40x60: { local: RECT, area: 2400 },
  rect25x50: { local: [[-12.5, -25], [12.5, -25], [12.5, 25], [-12.5, 25]], area: 1250 },
  Lshape: { local: [[-20, -20], [20, -20], [20, 0], [0, 0], [0, 20], [-20, 20]], area: 1200 },
  triangle: { local: [[-25, -20], [25, -20], [0, 20]], area: 1000 },
  circle4ha60: { local: CIRCLE, area: 30 * R_CIRCLE ** 2 * Math.sin(2 * Math.PI / 60) }, // 60-gon area
  rect40x60rot30: { local: rot(RECT, 30), area: 2400 },
};
const TYPES = ['condo', 'office', 'hotel'], ROWS = [8, 12, 30];
const stateFor = (plot, { roadEdge = 0, row = 12, type = 'condo' } = {}) => ({
  ...initial(), plot, roadEdge, roadWidth: row, roadWidthEdited: true, intent: { ...initial().intent, type },
});
const runPlot = (plot, opts) => compute(toInputs(stateFor(plot, opts)));
const gfa = (r) => Object.fromEntries(r.designs.map((d) => [d.key, d.gfa]));
const PARK = (c) => /PARK/i.test(c.ruleId);
/** Checks that fail and are not allowed. A parking row may fail only when notes include PARKING_SHORT. */
const badChecks = (d) => d.checks
  .filter((c) => !(c.pass === true || c.pass === 'info' || (PARK(c) && d.notes.some((n) => n.code === 'PARKING_SHORT'))))
  .map((c) => `${c.ruleId} (${c.label}) pass=${c.pass}`);

describe('T-10 oracle: end to end', () => {
  it('6 plots x ROW 8/12/30 x 3 types: compute ok, area within 0.5 %, checks pass', () => {
    const fails = [];
    for (const [name, { local, area }] of Object.entries(PLOTS)) {
      const plot = local.map(ll);
      const mine = shoelace(local);
      if (Math.abs(mine / area - 1) > 0.001) fails.push(`${name}: test area ${mine} vs ${area}`);
      for (const row of ROWS) for (const type of TYPES) {
        const tag = `${name} ROW ${row} ${type}`;
        const r = runPlot(plot, { row, type });
        if (!r.ok) { fails.push(`${tag}: compute not ok: ${r.error}`); continue; }
        if (!(Math.abs(r.site.area / area - 1) < 0.005)) fails.push(`${tag}: site.area ${r.site.area.toFixed(1)} vs ${area.toFixed(1)}`);
        for (const d of r.designs) {
          const bad = badChecks(d);
          if (bad.length) fails.push(`${tag} design ${d.key}: ${bad.join('; ')}`);
        }
      }
    }
    assert.deepEqual(fails, []);
  });
});

describe('T-10 oracle: orientation and translation', () => {
  it('clockwise and counter-clockwise drawings give the same GFA for A and B (0.5 %)', () => {
    const fails = [];
    for (const name of ['rect40x60', 'Lshape', 'triangle']) {
      const ccw = PLOTS[name].local, n = ccw.length;
      const cw = ccw.slice().reverse();
      const cwRoad = n - 2; // road edge 0 (p0->p1) is edge n-2 after reversal (cw[j] = p[n-1-j])
      for (const type of TYPES) {
        const a = runPlot(ccw.map(ll), { type, row: 12 }), b = runPlot(cw.map(ll), { type, row: 12, roadEdge: cwRoad });
        if (!a.ok || !b.ok) { fails.push(`${name} ${type}: not ok (${!a.ok ? a.error : b.error})`); continue; }
        for (const k of ['A', 'B']) {
          const ga = gfa(a)[k], gb = gfa(b)[k];
          if (ga === undefined || gb === undefined) { fails.push(`${name} ${type} ${k}: design missing`); continue; }
          if (!(Math.abs(ga / gb - 1) < 0.005)) fails.push(`${name} ${type} ${k}: CCW ${ga} vs CW ${gb}`);
        }
      }
    }
    assert.deepEqual(fails, []);
  });

  it('the same plot moved 2 km north-east keeps GFA for A and B (1 %)', () => {
    const d = 2000 / Math.SQRT2, fails = [];
    for (const name of ['rect40x60', 'Lshape', 'triangle']) {
      for (const type of TYPES) {
        const a = runPlot(PLOTS[name].local.map(ll), { type });
        const b = runPlot(PLOTS[name].local.map(([x, y]) => ll([x + d, y + d])), { type });
        if (!a.ok || !b.ok) { fails.push(`${name} ${type}: not ok`); continue; }
        for (const k of ['A', 'B']) {
          const ga = gfa(a)[k], gb = gfa(b)[k];
          if (!(Math.abs(ga / gb - 1) < 0.01)) fails.push(`${name} ${type} ${k}: at origin ${ga} vs moved ${gb}`);
        }
      }
    }
    assert.deepEqual(fails, []);
  });
});

describe('T-10 oracle: URL hash', () => {
  it('toHash then fromHash keeps plot (1e-6 deg), road edge, width and type; junk hashes give defaults', () => {
    // Round trip, 4-corner plot and the 60-vertex circle (the largest plot the hash allows)
    for (const local of [RECT, CIRCLE]) {
      const plot = local.map(ll);
      const s = { ...initial(), step: 5, view: 'plan', opt: 'B', floor: 3, plot, roadEdge: 2, roadWidth: 12.5, roadWidthEdited: true,
        intent: { ...initial().intent, type: 'hotel' } };
      const o = fromHash(toHash(s));
      assert.equal(o.plot.length, plot.length, 'plot length');
      o.plot.forEach((p, i) => {
        assert.ok(Math.abs(p[0] - plot[i][0]) < 1e-6 && Math.abs(p[1] - plot[i][1]) < 1e-6, `vertex ${i} moved`);
      });
      assert.equal(o.roadEdge, 2, 'road edge');
      assert.equal(o.roadWidth, 12.5, 'road width');
      assert.equal(o.roadWidthEdited, true, 'width edited flag');
      assert.equal(o.intent.type, 'hotel', 'type');
    }
    // Junk hashes: no throw, and the store keeps its defaults
    const many = `#p=${Array.from({ length: 5000 }, () => '100.5,13.7').join(';')}`;
    const junk = { '#p=abc': 'plot', [many]: 'plot', '#w=-5': 'roadWidth', '#t=<script>': 'intent', '#r=99': 'roadEdge', '#step=999': 'step' };
    const fails = [];
    for (const h of Object.keys(junk)) {
      let o;
      try { o = fromHash(h); } catch (e) { fails.push(`fromHash threw on ${h.slice(0, 20)}: ${e.message}`); continue; }
      if (junk[h] in o) fails.push(`${h.slice(0, 20)} set ${junk[h]}=${JSON.stringify(o[junk[h]]).slice(0, 40)}`);
      let st;
      try { st = createStore({ location: { hash: h }, history: { replaceState() {} } }).get(); } catch (e) { fails.push(`createStore threw on ${h.slice(0, 20)}: ${e.message}`); continue; }
      const d = initial();
      if (JSON.stringify(st.plot) !== JSON.stringify(d.plot)) fails.push(`${h.slice(0, 20)} changed the plot`);
      if (st.step !== 1 || st.roadWidth !== 30 || st.roadEdge !== 0 || st.intent.type !== 'condo') fails.push(`${h.slice(0, 20)} changed defaults`);
    }
    assert.deepEqual(fails, []);
  });
});

describe('T-10 oracle: state to engine to view model', () => {
  it('toInputs, compute, toViewModel: option figures, row sums, check fields and envelope polygon', () => {
    for (const local of [PLOTS.Lshape.local, RECT]) {
      const st = stateFor(local.map(ll), { row: 12, type: 'condo' });
      const r = compute(toInputs(st));
      assert.ok(r.ok, JSON.stringify(r.error));
      const c = toViewModel(r, st);
      assert.ok(c, 'view model is null');
      for (const k of ['A', 'B']) {
        const o = c.opts[k];
        assert.ok(o, `opts.${k} is null: ${c.missing[k]}`);
        for (const f of ['GFA', 'FAR', 'floors', 'height']) assert.ok(Number.isFinite(o[f]), `opts.${k}.${f} = ${o[f]}`);
        const sum = o.rows.reduce((s, x) => s + x.total, 0);
        assert.ok(Math.abs(sum - o.GFA) < 0.5, `opts.${k} rows sum ${sum} vs GFA ${o.GFA}`);
        for (const ch of o.checks) {
          assert.ok(typeof ch.id === 'string' && ch.id.length > 0, `check id ${JSON.stringify(ch.id)}`);
          assert.ok(typeof ch.label === 'string' && ch.label.length > 0, `check label for ${ch.id}`);
          assert.equal(typeof ch.pass, 'boolean', `check pass for ${ch.id}`);
        }
      }
      assert.ok(c.env.poly.length >= 3, `env.poly has ${c.env.poly.length} points`);
      assert.ok(c.env.poly.every((p) => p.every(Number.isFinite)), 'env.poly has a non-finite value');
    }
  });
});

describe('T-10 oracle: live loop with the real worker client and a fake worker', () => {
  it('20 rapid changes: at most 2 compute posts (latest wins); the last input is the one computed', () => {
    const posted = [];
    const worker = { postMessage: (m) => posted.push(m), onmessage: null };
    const eng = engineClient(worker);
    const store = createStore(undefined);
    startLive(store, eng);
    assert.equal(posted.length, 1, 'start should post once');
    for (let i = 0; i < 20; i++) store.set({ roadWidth: 10 + i, roadWidthEdited: true });
    assert.equal(posted.length, 1, 'changes while a call is pending must not post');
    worker.onmessage({ data: { id: 1, reply: { ok: false, error: 'stub' } } });
    assert.ok(posted.length <= 2, `posts = ${posted.length}`);
    assert.equal(posted[posted.length - 1].inputs.roads[0].rowM, 29, 'latest input not computed');
    assert.equal(store.get().result.error, 'stub', 'reply not stored');
    worker.onmessage({ data: { id: posted.length, reply: { ok: false, error: 'last' } } });
    assert.ok(posted.length <= 2, `posts after reply = ${posted.length}`);
    assert.equal(store.get().result.error, 'last');
  });

  it('a display toggle change posts nothing', () => {
    const posted = [];
    const worker = { postMessage: (m) => posted.push(m), onmessage: null };
    const eng = engineClient(worker);
    const store = createStore(undefined);
    startLive(store, eng);
    worker.onmessage({ data: { id: 1, reply: { ok: false, error: 'x' } } });
    const n = posted.length;
    store.set({ env: { ...store.get().env, far: false, setbacks: false } });
    store.set({ env: { ...store.get().env, roadPlane: false } });
    assert.equal(posted.length, n, 'toggle change posted a compute');
  });
});

describe('T-10 oracle: junk inputs never throw', () => {
  it('null, {}, version 2, NaN plot, 2-point plot, short edges, road rowM abc: each returns a reply object', () => {
    const good = toInputs(initial());
    const cases = {
      null: null,
      empty: {},
      version2: { ...good, version: 2 },
      nanPlot: { ...good, plot: [[NaN, 13.7], [100.6, 13.7], [100.6, 13.8], [100.5, 13.8]] },
      twoPoints: { ...good, plot: [[100.5, 13.7], [100.6, 13.7]], edges: [{ kind: 'road' }, { kind: 'neighbour' }] },
      shortEdges: { ...good, edges: [{ kind: 'road' }] },
      rowAbc: { ...good, roads: [{ ...good.roads[0], rowM: 'abc' }] },
    };
    const fails = [];
    for (const [name, inp] of Object.entries(cases)) {
      let r;
      try { r = compute(inp); } catch (e) { fails.push(`${name} threw: ${e.message}`); continue; }
      if (!r || typeof r.ok !== 'boolean') fails.push(`${name}: no ok flag`);
      if (['null', 'empty', 'version2', 'nanPlot', 'twoPoints'].includes(name) && r.ok !== false) fails.push(`${name}: expected ok false`);
    }
    assert.deepEqual(fails, []);
  });
});

describe('T-10 timing (logs only)', () => {
  it('median compute time per plot at ROW 12, condo', () => {
    const rows = [];
    for (const [name, { local }] of Object.entries(PLOTS)) {
      const inp = toInputs(stateFor(local.map(ll), { row: 12, type: 'condo' }));
      compute(inp); // warm-up
      const t = [];
      for (let i = 0; i < 9; i++) { const t0 = performance.now(); compute(inp); t.push(performance.now() - t0); }
      t.sort((a, b) => a - b);
      rows.push(`| ${name} | ${t[4].toFixed(1)} ms | ${t[0].toFixed(1)} ms | ${t[8].toFixed(1)} ms |`);
    }
    console.log(['TIMING (median of 9, ROW 12, condo)', '| plot | median | min | max |', '|---|---|---|---|', ...rows].join('\n'));
  });
});
