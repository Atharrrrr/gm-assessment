// FEAT-32 / FEAT-34 / FEAT-35 / FEAT-36: what is realistic on a plot, goals that change the result, one proposal, and links that keep the edits.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compute } from '../src/engine/index.js';
import { LIMITS } from '../src/engine/feasibility.js';
import { defaultProgram, normalise } from '../src/engine/program/program.js';
import { CATALOGUE, GROUPS } from '../src/engine/program/catalog.js';
import { initial, toInputs, toHash, fromHash, editsTo, editsFrom } from '../src/state/store.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { fixPatch, typePatch, vars, askedGot } from '../src/ui/views/findings.js';
import { clip } from '../src/engine/geo/clip.js';
import { multiArea } from '../src/engine/geo/polygon.js';
import { squareUp } from '../src/engine/designs/shape.js';
import en from '../src/ui/lang/feat/f34.en.js';
import th from '../src/ui/lang/feat/f34.th.js';

const LON0 = 100.585, LAT0 = 13.7197, KX = 108000, KY = 110600;
const state = (m, o = {}, intent = {}) => ({ ...initial(), step: 5, plot: m.map(([x, y]) => [LON0 + x / KX, LAT0 + y / KY]), ...o, intent: { ...initial().intent, ...intent } });
const go = (st) => { const r = compute(toInputs(st)); assert.ok(r.ok, r.error); return { ...r, c: toViewModel(r, { ...st, result: r }) }; };
const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const ids = (r) => r.findings.map((f) => f.id), find = (r, id) => r.findings.find((f) => f.id === id);
const DEMO = rect(60, 40), TINY = rect(12, 13), TRI = [[0, 0], [60, 0], [18, 52]];

describe('FEAT-35 plot and goals: realistic or not', () => {
  it('a hotel on a tiny plot is stopped, says why, and is not drawn', () => {
    const st = state(TINY, {}, { type: 'hotel' }), r = go(st), f = find(r, 'plotTiny');
    assert.equal(f.level, 'stop'); assert.equal(f.kind, 'practice'); assert.ok(f.fixes.length);
    assert.equal(r.c.best, null); assert.deepEqual(r.c.opts, { A: null, B: null, C: null }); assert.ok(r.c.stop);
    assert.equal(r.fits.hotel, 'stop');
  });
  it('a plot far too large for one building is flagged', () => { assert.ok(['plotHuge', 'plotBig'].some((x) => ids(go(state(rect(220, 220), {}, { type: 'condo' }))).includes(x))); });
  it('every type has limits that make sense', () => { for (const L of Object.values(LIMITS)) assert.ok(L.hard < L.area && L.area < L.max && L.width > 3 && L.units > 0); });
  it('the demo plot fits every type and has one proposal', () => {
    for (const type of ['condo', 'office', 'hotel', 'retail', 'mixed']) { const r = go(state(DEMO, {}, { type })); assert.ok(!r.findings.some((f) => f.level === 'stop'), type + ' ' + ids(r)); assert.ok(r.best && r.c.opts[r.best], type); }
  });
  it('too many hotel rooms: flagged with the number that fits, and the fix works', () => {
    const st = state(DEMO, {}, { type: 'hotel', target: 3000 }), r = go(st), f = find(r, 'target');
    assert.ok(f && f.v.got > 20 && f.v.got < 3000);
    const st2 = { ...st, ...fixPatch(st, r.c, f.fixes.find((x) => x.id === 'target')) };
    assert.equal(st2.intent.target, f.v.got); assert.ok(!find(go(st2), 'target'));
  });
  it('a ballroom that cannot fit is flagged, never dropped without a word; each fix changes the list', () => {
    const p = defaultProgram('hotel', 10); p.spaces.push({ id: 'ballroom', name: 'f28.sp.ballroom', custom: false, qty: 1, areaM2: 3000, shape: 'any', floors: { mode: 'one', list: [1] }, adjacent: [], daylight: false, frontage: false });
    const st = state(DEMO, { program: normalise(p) }, { type: 'hotel' }), r = go(st), f = r.findings.find((x) => x.space === 'ballroom');
    assert.ok(f, ids(r).join()); assert.equal(f.level, 'warn');
    const row = askedGot(r.c.opts[r.best], r.program).find((x) => x.id === 'ballroom'); assert.equal(row.got, 0);
    const size = fixPatch(st, r.c, f.fixes.find((x) => x.id === 'resize')).program.spaces.find((s) => s.id === 'ballroom'); assert.ok(size.areaM2 < 3000);
    assert.ok(!fixPatch(st, r.c, f.fixes.find((x) => x.id === 'drop')).program.spaces.some((s) => s.id === 'ballroom'));
  });
  it('eighty shops on the ground floor: says how many fit', () => {
    const p = normalise({ type: 'retail', spaces: defaultProgram('retail', 5).spaces.map((s) => (s.id === 'shops' ? { ...s, qty: 80 } : s)) }), r = go(state(DEMO, { program: p }, { type: 'retail', floors: 5 })), f = r.findings.find((x) => x.space === 'shops');
    assert.ok(f, ids(r).join()); assert.ok(f.v.got < 80);
  });
  it('a removed need (hotel reception) is flagged', () => {
    const p = normalise({ type: 'hotel', spaces: defaultProgram('hotel', 10).spaces.filter((s) => s.id !== 'reception') }), r = go(state(DEMO, { program: p }, { type: 'hotel' }));
    assert.ok(r.findings.some((f) => f.id === 'missing' && f.space === 'reception'));
  });
  it('with no list of their own, the user only gets spaces that fit', () => { for (const type of ['condo', 'office', 'hotel', 'mixed']) { const r = go(state(DEMO, {}, { type })); assert.ok(!r.findings.some((f) => f.about === 'space' && f.id.startsWith('space')), type + ' ' + JSON.stringify(r.findings.filter((f) => f.about === 'space'))); } });
});

describe('FEAT-34 goals change the result', () => {
  it('size, mix, target, shop floors and slim all reach the design', () => {
    const units = (i, o) => go(state(DEMO, o, i)).c.opts.A.units, n = units({ type: 'condo' });
    assert.ok(units({ type: 'condo', size: 's' }) > n); assert.ok(units({ type: 'condo', size: 'l' }) < n);
    const T = (mix) => { const l = go(state(DEMO, {}, { type: 'condo', mix })).c; return l.opts[l.best].layout.totals.units; };
    assert.ok((T({ studio: 100, one: 0, two: 0 }).studio ?? 0) > (T({ studio: 0, one: 0, two: 100 }).studio ?? 0));
    const few = go(state(DEMO, {}, { type: 'hotel', target: 40 })); assert.ok(few.c.opts[few.best].units >= 40 && few.c.opts[few.best].floors < go(state(DEMO, {}, { type: 'hotel' })).c.opts[few.best].floors);
    const shops = (podium) => { const r = go(state(DEMO, {}, { type: 'mixed', podium })); return r.c.opts[r.best].layout.totals.unitArea.shop ?? 0; };
    assert.ok(shops(3) > shops(1));
    assert.ok(go(state(DEMO, {}, { slim: 5 })).c.opts.A.F < go(state(DEMO)).c.opts.A.F);
  });
  it('a new type drops goals of the old one and keeps the spaces the user made', () => {
    const own = normalise({ type: 'condo', spaces: [...defaultProgram('condo').spaces, { id: 'custom-1', name: 'Music room', custom: true, qty: 1, areaM2: 30, shape: 'any', floors: { mode: 'one', list: [1] }, adjacent: [], daylight: false, frontage: false }] });
    const p = typePatch(state(DEMO, { program: own }, { target: 99 }), 'office'); assert.equal(p.intent.target, 0); assert.ok(p.program.spaces.some((s) => s.name === 'Music room')); assert.equal(p.program.type, 'office');
    assert.equal(typePatch(state(DEMO), 'hotel').program, null); assert.deepEqual(typePatch(state(DEMO), 'condo'), {});
  });
  it('the catalogue is rich, grouped and different per type', () => {
    for (const [type, l] of Object.entries(CATALOGUE)) { assert.ok(l.length >= 18, type); assert.ok(l.every((e) => GROUPS.includes(e.group))); assert.equal(new Set(l.map((e) => e.id)).size, l.length, type); }
    assert.ok(!CATALOGUE.office.some((e) => ['ballroom', 'pool', 'cinemas'].includes(e.id))); assert.ok(!CATALOGUE.condo.some((e) => ['reception', 'boh', 'ballroom', 'anchor'].includes(e.id)));
  });
});

describe('FEAT-32 footprint follows the plot', () => {
  it('triangle, trapezium and L: the building stays inside the rules, passes every check and uses most of the allowed ground', () => {
    for (const [name, m] of Object.entries({ TRI, trap: [[0, 0], [56, 0], [44, 34], [10, 30]], L: [[0, 0], [60, 0], [60, 24], [28, 24], [28, 56], [0, 56]] })) {
      const st = state(m), r = go(st), d = r.designs.find((x) => x.key === r.best), env = r.envelopes.find((e) => e.regime === d.regime), g = d.floors.find((f) => f.index === 0);
      assert.ok(multiArea(clip('difference', g.plate, env.slices[0].plate)) < 0.5, name + ' inside');
      assert.ok(d.checks.every((x) => x.pass !== false), name + ' ' + d.checks.filter((x) => x.pass === false).map((x) => x.label));
      const a = r.designs.find((x) => x.key === 'A'), ea = r.envelopes.find((e) => e.regime === a.regime);
      assert.ok(multiArea(a.floors.find((f) => f.index === 0).plate) > 0.4 * multiArea(ea.slices[0].plate), name + ' uses the ground');
      assert.ok(d.layout.totals.efficiency > 0.5, `${name} ${d.layout.totals.efficiency}`);
    }
  });
  it('a plot with an inside corner beside the road keeps the legal gap', () => { // a wall once cut across that corner, 1 m into the 3 m gap
    const m = [[18.11, -11.62], [13.55, -2.4], [15.43, 4.88], [5.41, 7.61], [-0.94, 16.31], [-10.59, 16.77], [-15.72, 11.03], [-17.2, 3.76], [-14.06, -4.25], [-7.12, -10.87], [1.67, -14.85], [11.46, -16.38]];
    const r = compute({ version: 1, plot: m.map(([x, y]) => [LON0 + x / KX, LAT0 + y / KY]), edges: m.map((_, i) => ({ kind: i ? 'neighbour' : 'road', roadId: 'r0' })), roads: [{ id: 'r0', rowM: 16, continuousToWideRoad: true }], zone: 'พ.3', buildingType: 'office', bonus: {}, assumptions: {}, intent: {} });
    const a = r.designs.find((d) => d.key === 'A');
    assert.deepEqual(a.checks.filter((c) => c.pass === false).map((c) => c.ruleId), []);
    assert.deepEqual(a.floors.filter((f) => f.index === 0 && f.plate.some((p) => p[0].length > 14)).length, 0, 'walls stay straight');
  });
  it('squareUp keeps the shape inside and cuts needle corners', () => {
    const P = [[[[0, 0], [50, 0], [4, 12]]]], s = squareUp(P); assert.ok(multiArea(clip('difference', s, P)) < 0.5); assert.ok(multiArea(s) > 0.4 * multiArea(P));
  });
});

describe('FEAT-36 proposal and links', () => {
  it('the link keeps the room edits; bad edits are ignored', () => {
    const edits = { A: { 3: [{ op: 'split', id: 'u1' }, { op: 'wall', id: 'u1', with: 'u2', by: 0.5 }, { op: 'use', id: 'u3', kind: 'space', ref: 'own', name: 'Music, "room"' }, { op: 'merge', id: 'u4', with: 'u5' }] } };
    const s = state(DEMO, { edits }), o = fromHash(toHash(s)); assert.deepEqual(o.edits, edits); assert.deepEqual(editsFrom(editsTo(edits)), edits);
    for (const bad of ['x', '[]x', '[["Z",1,"split","a","","",""]]', '[["A",-1,"split","a","","",""]]', '[["A",1,"wall","a","b","x",""]]', '[["A",1,"use","a","core","",""]]', '{"a":1}', '[1]', 'x'.repeat(9000)]) assert.equal(editsFrom(bad), null, bad.slice(0, 30));
    assert.ok(!toHash(state(DEMO)).includes('&e='));
  });
  it('edits change the count in the result', () => {
    const st = state(DEMO), r = go(st), d = r.designs.find((x) => x.key === r.best), k = d.layout.map[3], home = d.layout.map.indexOf(k), n = d.layout.map.filter((x) => x === k).length, u = d.layout.floors[k].rooms.find((x) => x.kind === 'unit');
    const r2 = go({ ...st, edits: { [r.best]: { [home]: [{ op: 'use', id: u.id, kind: 'space', ref: 'gym' }] } } }), d2 = r2.designs.find((x) => x.key === r.best);
    assert.ok(n > 1); assert.equal(d2.units, d.units - n);
  });
  it('goals round trip in the link', () => {
    const i = { ...initial().intent, type: 'mixed', floors: 12, size: 'l', target: 60, podium: 3, slim: 2, mix: { studio: 10, one: 40, two: 50 } };
    assert.deepEqual(fromHash(toHash(state(DEMO, {}, i))).intent, i);
  });
});

describe('FEAT-31/35 texts', () => {
  const src = readFileSync(new URL('../src/engine/feasibility.js', import.meta.url), 'utf8');
  it('en and th have the same keys; every finding and fix has its texts', () => {
    assert.deepEqual(Object.keys(en).sort().filter((k) => !k.endsWith('.1')), Object.keys(th).sort().filter((k) => !k.endsWith('.1')));
    const f = ['zoneNo', 'plotTiny', 'plotThin', 'plotSmall', 'plotNarrow', 'plotHuge', 'plotBig', 'noDesign', 'plateTiny', 'fewM2', 'fewUnits', 'parking', 'target', 'targetOk', 'floorsLow', 'floorsLaw', 'floorsFar', 'floorsPlane', 'mix', 'moved', 'spaceMany', 'spaceBig', 'spaceFull', 'missing', 'needsKitchen', 'smallKitchen', 'smallBoh', 'tooShared', 'muchCorridor', 'shopsHigh', 'dark', 'allGood'];
    for (const k of f) { assert.ok(src.includes(`'${k}'`), k + ' in the engine'); assert.ok(en['fz.' + k] && en[`fz.${k}.why`], k); }
    for (const m of src.matchAll(/id: '(\w+)', v:/g)) assert.ok(en['fz.fix.' + m[1]], m[1]);
    for (const m of src.matchAll(/\badd\('(\w+)'/g)) assert.ok(f.includes(m[1]), m[1]);
  });
  it('the tagline', () => { for (const l of [en, th]) for (const k of ['app.tag', 'home.eyebrow', 'rep.sub']) assert.equal(l[k], 'Possibility Takes Shape'); });
  it('no text is left with an empty {slot}', () => {
    for (const [m, o, i] of [[TINY, {}, { type: 'hotel' }], [DEMO, {}, { type: 'hotel', target: 3000 }], [DEMO, {}, { floors: 45 }], [rect(220, 220), {}, {}], [rect(20, 20), {}, { type: 'office' }], [rect(9, 60), {}, {}]])
      for (const f of go(state(m, o, i)).findings) for (const k of ['fz.' + f.id, `fz.${f.id}.why`]) for (const [, slot] of en[k].matchAll(/\{(\w+)\}/g)) assert.ok(vars(f.v)[slot] !== undefined, `${k} {${slot}}`);
  });
});
