// FEAT-01..04 (oracle): seeded property tests for the non-DOM UI layer: store hash, view model, check text, snap.
// Skips compare.js: it imports DOM helpers and the 3D renderer at module load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, toInputs, toHash, fromHash } from '../src/state/store.js';
import { toViewModel, checkText } from '../src/state/viewmodel.js';
import { compute } from '../src/engine/index.js';
import { snapRect } from '../src/scene/snap.js';

// ---- seeded PRNG (mulberry32): the same seed gives the same plots on every run
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const R = rng(20261206);
const pick = (xs) => xs[Math.floor(R() * xs.length)];
const LAT = 13.72, LNG = 100.585, M_DEG = 111320, KX = M_DEG * Math.cos(LAT * Math.PI / 180);
const KINDS = ['rect', 'rotated', 'tri', 'L', 'trap'];
const ROADS = [6, 8, 10, 12, 16, 30];
const TYPES = ['condo', 'office', 'hotel'];

/** Local metres (CCW, centred) of a shape with the given area. */
function shape(kind, area) {
  let pts;
  if (kind === 'tri') {
    const b = Math.sqrt(area * 2 * (1 + R())), h = 2 * area / b, x = b * (0.2 + 0.6 * R());
    pts = [[0, 0], [b, 0], [x, h]];
  } else if (kind === 'L') {
    const s = Math.sqrt(area / 0.84), wn = 0.4 * s, hn = 0.4 * s; // 0.84 s² left after the 0.4 s notch
    pts = [[0, 0], [s, 0], [s, s - hn], [s - wn, s - hn], [s - wn, s], [0, s]];
  } else if (kind === 'trap') {
    const b1 = Math.sqrt(area) * (1 + R()), b2 = b1 * (0.3 + 0.5 * R()), h = 2 * area / (b1 + b2), o = (b1 - b2) * R();
    pts = [[0, 0], [b1, 0], [o + b2, h], [o, h]];
  } else {
    const w = Math.sqrt(area * (1 + 1.5 * R())), h = area / w;
    pts = [[0, 0], [w, 0], [w, h], [0, h]];
  }
  if (kind === 'rotated') { const a = R() * 2 * Math.PI; pts = pts.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]); }
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  pts = pts.map(([x, y]) => [x - cx, y - cy]);
  const signed = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0);
  return signed < 0 ? pts.reverse() : pts;
}
const toLngLat = ([x, y]) => [LNG + x / KX, LAT + y / M_DEG];

/** 40 seeded cases: a plot, road side, road width, type and display toggles. */
const cases = Array.from({ length: 40 }, (_, i) => {
  const kind = KINDS[i % KINDS.length], area = 400 + R() * 19600;
  const base = initial();
  const state = {
    ...base, step: 3, plot: shape(kind, area).map(toLngLat), roadEdge: 0, roadWidth: pick(ROADS), roadWidthEdited: true,
    intent: { ...base.intent, type: pick(TYPES) },
    env: { ...base.env, roadPlane: R() < 0.8, highrise: R() < 0.9, setbacks: R() < 0.9, far: R() < 0.9 },
  };
  state.roadEdge = Math.floor(R() * state.plot.length);
  const result = compute(toInputs(state));
  const vm = toViewModel(result, { ...state, result });
  return { i, kind, state, result, vm };
});
const okCases = cases.filter((c) => c.result.ok);

test('prop: 40 seeded plots, most of them compute', () => {
  assert.equal(cases.length, 40);
  assert.ok(okCases.length >= 30, `only ${okCases.length} of 40 plots compute`);
});

test('prop: hash round trip keeps plot (1e-6 deg), road edge, width and type', () => {
  for (const c of cases) {
    const o = fromHash(toHash(c.state));
    assert.equal(o.plot.length, c.state.plot.length, `case ${c.i}`);
    o.plot.forEach((q, k) => {
      assert.ok(Math.abs(q[0] - c.state.plot[k][0]) < 1e-6 && Math.abs(q[1] - c.state.plot[k][1]) < 1e-6, `case ${c.i} vertex ${k}`);
    });
    assert.equal(o.roadEdge, c.state.roadEdge, `case ${c.i} road edge`);
    assert.equal(o.roadWidth, c.state.roadWidth, `case ${c.i} road width`);
    assert.equal(o.intent.type, c.state.intent.type, `case ${c.i} type`);
  }
});

test('prop: view model is an object for every result that is ok, and every option number is finite', () => {
  for (const c of cases) {
    assert.equal(c.vm === null, !c.result.ok, `case ${c.i}: null view model only when the result is not ok`);
    if (!c.vm) continue;
    for (const k of ['A', 'B']) {
      const o = c.vm.opts[k];
      if (!o) continue;
      for (const f of ['GFA', 'FAR', 'floors', 'height', 'units', 'parkProv', 'open']) {
        assert.ok(Number.isFinite(o[f]), `case ${c.i} opts.${k}.${f} = ${o[f]}`);
      }
    }
  }
});

test('prop: envelope heights are consistent (hLaw >= hMax, hLaw Infinity only without road plane, farZ null or > 0)', () => {
  for (const { i, state, vm } of okCases) {
    if (!vm) continue;
    const e = vm.env;
    assert.ok(e.hLaw >= e.hMax - 1e-6, `case ${i}: hLaw ${e.hLaw} < hMax ${e.hMax}`);
    if (e.hLaw === Infinity) assert.equal(state.env.roadPlane, false, `case ${i}: hLaw Infinity with road plane on`);
    assert.ok(e.farZ === null || e.farZ > 0, `case ${i}: farZ ${e.farZ}`);
  }
});

test('prop: every option row sits under the drawn high-rise envelope (z1 <= max env.z)', () => {
  let checked = 0;
  for (const { i, vm } of okCases) {
    if (!vm || vm.env.cap !== null || !vm.env.z.length) continue;
    const top = Math.max(...vm.env.z);
    for (const k of ['A', 'B']) for (const row of vm.opts[k]?.rows ?? []) {
      checked++;
      assert.ok(row.z1 <= top + 1e-6, `case ${i} opts.${k} row ${row.label}: z1 ${row.z1} > ${top}`);
    }
  }
  assert.ok(checked > 0, 'no high-rise rows were checked');
});

test('prop: a road under 10 m gives a 23 m cap and every option height at or under 23 m', () => {
  let checked = 0;
  for (const { i, vm, state } of okCases) {
    if (!vm || state.roadWidth >= 10) continue;
    checked++;
    assert.equal(vm.env.cap, 23, `case ${i}: low-rise envelope cap`);
    for (const k of ['A', 'B']) if (vm.opts[k]) assert.ok(vm.opts[k].height <= 23 + 1e-6, `case ${i} opts.${k} height ${vm.opts[k].height}`);
  }
  assert.ok(checked > 0, 'no low-rise results were checked');
});

test('prop: the rule toggles only change the step-3 view; from step 4 the envelope matches the designs', () => {
  for (const { i, vm, state, result } of okCases) {
    if (!vm) continue;
    const off = toViewModel(result, { ...state, result, step: 5, env: { setbacks: false, roadPlane: false, highrise: false, far: false } });
    const on = toViewModel(result, { ...state, result, step: 5 });
    assert.ok(on, `case ${i}: no view model`);
    assert.deepEqual(off?.env, on?.env, `case ${i}: toggles leak past step 3`);
    if (on && on.env.cap === 23) for (const k of ['A', 'B']) if (on.opts[k]) assert.ok(on.opts[k].height <= 23 + 1e-6, `case ${i} opts.${k} height ${on.opts[k].height}`);
  }
});

test('prop: checkText never shows NaN, undefined, null, -0, == or <= / >=', () => {
  const bad = /NaN|undefined|null|(?<![\d.])-0(?![\d.])|== |<=|>=/;
  let n = 0;
  for (const c of cases) {
    if (!c.result.ok) continue;
    for (const d of c.result.designs) for (const chk of d.checks) {
      const text = checkText(chk);
      n++;
      assert.doesNotMatch(text, bad, `case ${c.i} ${chk.ruleId}: "${text}"`);
    }
  }
  assert.ok(n > 0, 'no checks were read');
});

test('prop: snapRect gives a clear 60 x 40 m rectangle parallel to the nearest road', () => {
  let clearN = 0;
  for (let k = 0; k < 200; k++) {
    // Road: a straight line 300 m long, at distance d from the origin, with a random direction.
    const mk = (d, th, phi) => [[d * Math.cos(phi) - 150 * Math.cos(th), d * Math.sin(phi) - 150 * Math.sin(th)], [d * Math.cos(phi) + 150 * Math.cos(th), d * Math.sin(phi) + 150 * Math.sin(th)]];
    const d1 = 10 + R() * 50, th1 = R() * Math.PI, phi1 = R() * 2 * Math.PI;
    const segs = [mk(d1, th1, phi1)];
    if (R() < 0.5) segs.push(mk(d1 + 20 + R() * 70, R() * Math.PI, R() * 2 * Math.PI));
    const r = snapRect(segs);
    assert.ok(r, `case ${k}: a road within 100 m gave null`);
    assert.ok(Math.abs(shoelace(r.ring) - 2400) / 2400 < 0.01, `case ${k}: area ${shoelace(r.ring)}`);
    if (!r.clear) continue;
    clearN++;
    for (const s of segs) assert.equal(crossesRing(s, r.ring), false, `case ${k}: road crosses a clear rectangle`);
    // The nearest road is segs[0] or the closer of the two; compare the long side with it.
    const near = segs.reduce((b, s) => (distOrigin(s) < distOrigin(b) ? s : b));
    const ang = Math.abs(angleDeg(r.ring[1], r.ring[0]) - angleDeg(near[1], near[0])) % 180;
    assert.ok(Math.min(ang, 180 - ang) <= 2, `case ${k}: long side ${ang.toFixed(2)} deg off the road`);
  }
  assert.ok(clearN > 50, `only ${clearN} clear rectangles were checked`);
});

// ---- helpers for the snap test (independent of snap.js internals)
function shoelace(ring) {
  return Math.abs(ring.reduce((s, p, i) => s + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)) / 2;
}
const orient = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const properCross = (a, b, c, d) => orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if ((ring[i][1] > p[1]) !== (ring[j][1] > p[1]) && p[0] < (ring[j][0] - ring[i][0]) * (p[1] - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) inside = !inside;
  }
  return inside;
}
/** True when the segment crosses a ring edge or has an end inside the ring. */
function crossesRing(seg, ring) {
  if (inRing(seg[0], ring) || inRing(seg[1], ring)) return true;
  return ring.some((p, i) => properCross(seg[0], seg[1], p, ring[(i + 1) % ring.length]));
}
const distOrigin = (seg) => {
  const [a, b] = seg, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const u = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / l2));
  return Math.hypot(a[0] + u * dx, a[1] + u * dy);
};
const angleDeg = (p, q) => (Math.atan2(p[1] - q[1], p[0] - q[0]) * 180) / Math.PI;

test('prop: checkText of a row check with pass info is empty', () => {
  assert.equal(checkText({ pass: 'info', op: '<=', unit: 'm', limit: 1, measured: 2, where: 'x' }), '');
});
