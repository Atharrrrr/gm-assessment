// FEAT-10: store, URL hash, worker client, live loop and the view-model adapter.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initial, toInputs, toHash, fromHash } from '../src/state/store.js';
import { startLive } from '../src/state/live.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { engineClient } from '../src/worker/client.js';
import { hashInputs } from '../src/state/hash.js';
import { compute } from '../src/engine/index.js';

const store = () => createStore(undefined); // no window: no hash sync

describe('FEAT-10 URL hash', () => {
  it('round trips step, view, opt, floor, plot, road, width and type', () => {
    const s = { ...initial(), step: 5, view: 'plan', opt: 'B', optPicked: true, floor: 3, roadEdge: 2, roadWidth: 12.5, roadWidthEdited: true, intent: { ...initial().intent, type: 'hotel' } };
    const h = toHash(s), o = fromHash(h);
    assert.match(h, /p=[\d.]+,[\d.]+;/);
    assert.deepEqual([o.step, o.view, o.opt, o.floor, o.roadEdge, o.roadWidth, o.roadWidthEdited, o.intent.type], [5, 'plan', 'B', 3, 2, 12.5, true, 'hotel']);
    assert.equal(o.plot.length, 4);
    s.plot.forEach((p, i) => { assert.ok(Math.abs(p[0] - o.plot[i][0]) < 1e-6 && Math.abs(p[1] - o.plot[i][1]) < 1e-6); });
  });
  it('a bad hash gives the defaults and never throws', () => {
    for (const h of ['', '#', '#%%%', '#p=1,2;3,4&r=0', '#p=100,13;100.1,13;NaN,1', '#p=100,13;100.1,13;100.1,13.1&r=7', '#floor=abc'])
      assert.ok(!('plot' in fromHash(h)) || h.includes('100.1,13.1'), h);
    assert.equal(fromHash('#p=100,13;100.1,13;100.1,13.1&r=7').roadEdge, undefined);
    assert.deepEqual(fromHash('#step=99&view=x&opt=Z&p=abc&r=9&w=-4&t=castle'), {});
    const s = createStore({ location: { hash: '#p=junk&step=zz' }, history: { replaceState() {} } });
    assert.deepEqual(s.get().plot, initial().plot);
    assert.equal(s.get().step, 1);
  });
  it('a store built on a hash with a plot uses that plot', () => {
    const h = toHash({ ...initial(), step: 2, roadEdge: 1 });
    const s = createStore({ location: { hash: h }, history: { replaceState() {} } });
    assert.equal(s.get().step, 2); assert.equal(s.get().roadEdge, 1); assert.equal(s.get().site, true);
  });
  it('FEAT-37: a link at step 1 keeps a picked site; the demo plot is not a picked site', () => {
    const site = (/** @type {any} */ st) => createStore({ location: { hash: toHash(st) }, history: { replaceState() {} } }).get().site;
    assert.equal(site(initial()), false);
    assert.equal(site({ ...initial(), plot: initial().plot.map(([x, y]) => [x + 0.001, y]) }), true);
  });
});

describe('FEAT-16b / FEAT-17 state', () => {
  it('r2, w2 and z round trip; a bad r2 is dropped', () => {
    const s = { ...initial(), step: 2, roadEdge: 0, roadEdge2: 1, roadWidth2: 9, roadWidth2Edited: true, zone: 'ย.9' };
    const h = toHash(s), o = fromHash(h);
    assert.match(h, /r2=1/); assert.match(h, /w2=9/); assert.match(h, /z=/);
    assert.deepEqual([o.roadEdge2, o.roadWidth2, o.roadWidth2Edited, o.zone], [1, 9, true, 'ย.9']);
    assert.ok(!toHash(initial()).includes('r2=') && !toHash(initial()).includes('z='));
    const p = toHash(initial()).replace(/&r=0/, '&r=0');
    for (const bad of ['&r2=0', '&r2=9', '&r2=x', '&r2=-1']) assert.equal(fromHash(p + bad).roadEdge2, undefined, bad);
    assert.equal(fromHash(p + '&w2=-4&z=ย.99').roadWidth2, undefined); assert.equal(fromHash(p + '&z=ย.99').zone, undefined); assert.equal(fromHash(p + '&z=ย.7').zone, 'ย.7'); // FEAT-23: ย.7 is a preview zone now
    assert.equal(fromHash(p + '&z=อ.1').zone, undefined); // an unsupported zone is never picked from a link
    assert.equal(fromHash('#opt=C').opt, 'C');
  });
  it('toInputs builds two roads and the zone', () => {
    const i = toInputs({ ...initial(), roadEdge: 0, roadEdge2: 1, roadWidth2: 9, roadWidth2Edited: true, zone: 'ย.8' });
    assert.deepEqual(i.edges.map((e) => e.roadId ?? '-'), ['r0', 'r1', '-', '-']);
    assert.deepEqual(i.roads[1], { id: 'r1', rowM: 9, rowAssumed: false, continuousToWideRoad: true });
    assert.equal(i.zone, 'ย.8');
    const one = toInputs({ ...initial(), roadEdge2: 0 }); // same as the first road: ignored
    assert.equal(one.roads.length, 1); assert.equal(toInputs({ ...initial(), roadEdge2: 7 }).roads.length, 1);
  });
  it('zone auto uses the city map answer, else ย.10', () => {
    assert.equal(toInputs(initial()).zone, 'ย.10');
    assert.equal(toInputs({ ...initial(), bmaZone: 'ย.9' }).zone, 'ย.9');
    assert.equal(toInputs({ ...initial(), bmaZone: 'ย.9', zone: 'ย.10' }).zone, 'ย.10');
  });
  it('undo restores the second road side', () => {
    const s = store(); s.checkpoint(); s.set({ roadEdge2: 2 }); s.undo(); assert.equal(s.get().roadEdge2, -1);
  });
});

describe('FEAT-10 store', () => {
  it('toInputs has the version 1 shape', () => {
    const i = toInputs({ ...initial(), roadEdge: 2 });
    assert.equal(i.version, 1);
    assert.deepEqual(i.edges.map((e) => e.kind), ['neighbour', 'neighbour', 'road', 'neighbour']);
    assert.deepEqual(i.roads, [{ id: 'r0', rowM: 30, rowAssumed: true, continuousToWideRoad: true }]);
    assert.equal(i.edges[2].roadId, 'r0');
    assert.deepEqual(i.toggles, { setbacks: true, plane: true, regime: true, far: true });
    assert.equal(i.intent.targetFloors, 24);
  });
  it('undo and redo restore the plot', () => {
    const s = store(), p0 = s.get().plot;
    s.checkpoint(); s.set({ plot: p0.slice(0, 3) });
    assert.equal(s.get().plot.length, 3); assert.equal(s.get().undoN, 1);
    s.undo(); assert.equal(s.get().plot, p0); assert.equal(s.get().redoN, 1);
    s.redo(); assert.equal(s.get().plot.length, 3);
    s.reset(); assert.equal(s.get().plot.length, 4);
  });
  it('subscribe notifies, and unsubscribe stops it', () => {
    const s = store(); let n = 0;
    const off = s.subscribe(() => n++);
    s.set({ opt: 'B' }); s.set({ opt: 'B' }); off(); s.set({ opt: 'A' });
    assert.equal(n, 1);
  });
});

describe('FEAT-10 latest-wins client', () => {
  it('three fast calls run only the first and the last', () => {
    const posted = [], worker = { postMessage: (m) => posted.push(m), onmessage: null }, got = [];
    const c = engineClient(worker, (r) => got.push(r));
    c.compute({ n: 1 }); c.compute({ n: 2 }); c.compute({ n: 3 });
    assert.deepEqual(posted.map((m) => m.inputs.n), [1]);
    worker.onmessage({ data: { id: 1, reply: 'r1' } });
    assert.deepEqual(posted.map((m) => m.inputs.n), [1, 3]);
    worker.onmessage({ data: { id: 2, reply: 'r3' } });
    assert.deepEqual(got, ['r1', 'r3']);
    c.compute({ n: 4 });
    assert.equal(posted.length, 3);
  });
});

describe('FEAT-10 live loop', () => {
  it('computes on start, on input change, not on display toggles or results', () => {
    const s = store(), calls = [], eng = { compute: (i) => calls.push(i) };
    const stop = startLive(s, eng);
    assert.equal(calls.length, 1);
    s.set({ env: { ...s.get().env, far: false } });           // display toggle
    s.set({ step: 3, view: '3d', opt: 'B' });                  // navigation
    assert.equal(calls.length, 1);
    s.set({ roadWidth: 12, roadWidthEdited: true }); assert.equal(calls.length, 2);
    s.set({ intent: { ...s.get().intent, floors: 30 } }); assert.equal(calls.length, 3);
    s.set({ plot: s.get().plot.slice().reverse() }); assert.equal(calls.length, 4);
    eng.onResult({ ok: false, error: 'x' });                   // a reply is stored and does not loop
    assert.equal(s.get().result.error, 'x'); assert.equal(calls.length, 4);
    stop(); s.set({ roadWidth: 20 }); assert.equal(calls.length, 4);
  });
});

describe('FEAT-10 view model', () => {
  const MOCK_C = ['A', 'W', 'fe', 'a', 'b', 'lengths', 'rai', 'hr', 'env', 'opts'];
  const MOCK_ENV = ['poly', 'z', 'area', 'setback', 'law', 'lawP', 'lawArea', 'hMax', 'cap'];
  const MOCK_OPT = ['key', 'name', 'shape', 'color', 'floors', 'height', 'GFA', 'FAR', 'units', 'unitLabel', 'avgUnit', 'parkReq', 'parkProv',
    'open', 'openReq', 'rows', 'checks', 'pass', 'total', 'F', 'cover', 'podium'];
  const MOCK_ROW = ['label', 'short', 'floors', 'per', 'poly', 'z0', 'z1', 'total', 'typical', 'parking'];
  const st = initial(), r = compute(toInputs(st)), c = toViewModel(r, st);
  it('has every field the prototype returns', () => {
    for (const k of MOCK_C) assert.ok(k in c, `c.${k}`);
    for (const k of MOCK_ENV) assert.ok(k in c.env, `env.${k}`);
    for (const k of MOCK_OPT) assert.ok(k in c.opts.A && k in c.opts.B, `opts.${k}`);
    assert.ok('C' in c.opts && 'C' in c.missing); // FEAT-17: the third design slot (null until the engine makes one)
    for (const k of MOCK_ROW) assert.ok(c.opts.A.rows.every((x) => k in x), `row.${k}`);
    for (const k of ['id', 'label', 'text', 'pass']) assert.ok(c.opts.A.checks.every((x) => k in x), `check.${k}`);
  });
  it('is consistent: rows sum to GFA, FAR and counts match', () => {
    for (const o of [c.opts.A, c.opts.B]) {
      assert.ok(Math.abs(o.rows.reduce((s, x) => s + x.total, 0) - o.GFA) < 0.5);
      assert.ok(Math.abs(o.FAR - o.GFA / c.A) < 1e-9);
      assert.equal(o.total, o.checks.filter((k) => !k.info).length);
      assert.ok(o.rows.every((x) => x.poly.length >= 3));
      assert.equal(o.rows.filter((x) => x.typical).length, 1);
    }
    assert.ok(c.env.hMax > 0 && c.env.poly.length >= 3 && c.env.z.length === c.env.poly.length);
    assert.ok(c.env.area <= c.A + 1e-6 && c.env.lawArea < c.A);
  });
  it('toggles change the display only', () => {
    const off = toViewModel(r, { ...st, step: 3, env: { ...st.env, setbacks: false } }); // toggles apply in step 3 only
    assert.ok(Math.abs(off.env.area - c.A) < 1e-6 && off.env.lawArea === c.env.lawArea);
  });
  it('gives null for no result or an error, and null options with a reason', () => {
    assert.equal(toViewModel(null, st), null);
    assert.equal(toViewModel({ ok: false, error: 'x' }, st), null);
    const gone = toViewModel({ ...r, designs: [] }, st);
    assert.equal(gone.opts.A, null); assert.equal(gone.opts.B, null);
    assert.ok(gone.missing.A.length > 5);
  });
});

describe('FEAT-10 fix pass', () => {
  it('an old reply after new inputs is ignored; the last good result stays', () => {
    const s = store(), eng = { compute() {} };
    startLive(s, eng);
    const old = compute(toInputs(s.get()));
    eng.onResult(old); assert.equal(s.get().result, old);
    s.set({ roadWidth: 12, roadWidthEdited: true });
    eng.onResult(compute(toInputs({ ...initial(), roadWidth: 20 })));      // reply for other inputs
    assert.equal(s.get().result, old);
    const fresh = compute(toInputs(s.get()));
    eng.onResult(fresh); assert.equal(s.get().result, fresh);
    assert.equal(hashInputs(toInputs(s.get())), fresh.inputsHash);
  });
  it('stop clears onResult', () => {
    const s = store(), eng = { compute() {} }, stop = startLive(s, eng);
    stop(); assert.equal(eng.onResult, undefined);
  });
  it('the view model reads width, type and road from the result, not the current state', () => {
    const st = initial(), r = compute(toInputs(st));
    const c = toViewModel(r, { ...st, roadWidth: 5, roadEdge: 2, intent: { ...st.intent, type: 'hotel' } });
    assert.equal(c.W, 30); assert.equal(c.opts.A.unitLabel, 'Homes'); assert.equal(c.fe, 0); assert.equal(c.inputEdge, 0);
    assert.deepEqual(c.toSvg([3, 4]), [3, -4]);
  });
  it('a blocked envelope gives z = [] and a reason', () => {
    const st = initial(), r = compute(toInputs(st)), blocked = { ...r, envelopes: r.envelopes.map((e) => ({ ...e, allowed: false, reason: 'No room.' })) };
    const c = toViewModel(blocked, st);
    assert.deepEqual(c.env.z, []); assert.equal(c.env.blocked, 'No room.');
  });
  it('the worker crash reaches onResult and the waiting job starts', () => {
    const posted = [], got = [], w = { postMessage: (m) => posted.push(m), onmessage: null };
    const c = engineClient(w, (r) => got.push(r));
    c.compute({ n: 1 }); c.compute({ n: 2 });
    w.onerror(new Error('boom'));
    assert.equal(got[0].ok, false); assert.match(got[0].error, /calculator stopped/);
    assert.deepEqual(posted.map((m) => m.inputs.n), [1, 2]);
    w.onmessageerror(); assert.equal(got.length, 2);
  });
  it('a throwing onResult does not block the waiting job', () => {
    const posted = [], w = { postMessage: (m) => posted.push(m), onmessage: null };
    const c = engineClient(w, () => { throw new Error('bad handler'); });
    c.compute({ n: 1 }); c.compute({ n: 2 });
    assert.throws(() => w.onmessage({ data: { reply: 1 } }), /bad handler/);
    assert.deepEqual(posted.map((m) => m.inputs.n), [1, 2]);
  });
  it('hashchange changes only what the hash holds and keeps the same plot', () => {
    const win = { location: { hash: '' }, history: { replaceState(_, __, h) { win.location.hash = h; } }, fire: null, addEventListener(t, f) { this.fire = f; } };
    const s = createStore(win);
    s.set({ intent: { ...s.get().intent, floors: 40, parking: 'podium' } });
    const plot = s.get().plot;
    win.location.hash = '#t=hotel'; win.fire();
    assert.equal(s.get().intent.type, 'hotel'); assert.equal(s.get().intent.floors, 40); assert.equal(s.get().intent.parking, 'podium');
    win.location.hash = toHash(s.get()); win.fire();                       // rounded plot: not replaced
    assert.equal(s.get().plot, plot);
    const prog = { type: 'hotel', spaces: [] }; s.set({ program: prog });   // FEAT-28: a full link keeps an equal programme, drops it when pg is missing
    win.location.hash = toHash(s.get()); win.fire(); assert.equal(s.get().program, prog);
    win.location.hash = toHash({ ...s.get(), program: null }); win.fire(); assert.equal(s.get().program, null);
    s.checkpoint(); for (let i = 0; i < 120; i++) s.checkpoint();
    assert.equal(s.get().undoN, 100);
  });
  it('compute warns about an unknown road id', () => {
    const i = toInputs(initial()); i.edges[0].roadId = 'nope';
    const r = compute(i);
    assert.ok(r.ok && r.warnings.some((w) => w.code === 'ROAD_UNKNOWN'));
    assert.equal(r.rowM, 30); assert.equal(r.buildingType, 'condo');
  });
});
