// FEAT-01..04: tests for the pure parts of the UI (no DOM), plus a static scan of the UI source for CSP-unsafe patterns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { ringToLngLat, plotFeatures, roadFeatures, envFeatures } from '../src/scene/layers.js';
import { makeProjection } from '../src/engine/geo/project.js';
import { esc } from '../src/ui/dom.js';
import { t } from '../src/ui/i18n.js';
import en from '../src/ui/lang/en.js';
import th from '../src/ui/lang/th.js';
import f20en from '../src/ui/lang/feat/f20.en.js';
import f16en from '../src/ui/lang/feat/f16.en.js';
import f17en from '../src/ui/lang/feat/f17.en.js';
import f21en from '../src/ui/lang/feat/f21.en.js';
import f23en from '../src/ui/lang/feat/f23.en.js';
import f24en from '../src/ui/lang/feat/f24.en.js';
import f28en from '../src/ui/lang/feat/f28.en.js';
import f29en from '../src/ui/lang/feat/f29.en.js';
import f30en from '../src/ui/lang/feat/f30.en.js';
import { PLACES, findPlaces, plotAt, longestSide, ruleValue, isShortValue, zoneFacts } from '../src/ui/format.js';
import { area, selfX, edgeLengths, plotMetres } from '../src/ui/geom.js';
import { check, remapRoadEdge, parseCoord } from '../src/ui/views/site.js';
import { checkItem } from '../src/ui/views/options.js';
import { num, sign } from '../src/ui/views/compare.js';
import { demoPlot, createStore, toInputs } from '../src/state/store.js';
import { snapRect } from '../src/scene/snap.js';
import { stepsBack } from '../src/ui/format.js';
import { meaning } from '../src/ui/views/compare.js';
import { checkText, toViewModel } from '../src/state/viewmodel.js';
import { compute } from '../src/engine/index.js';
import { startLive } from '../src/state/live.js';

const ORIGIN = [100.5851, 13.7197];

test('layers: a local ring becomes a closed lng/lat ring, and the points round-trip', () => {
  const local = [[-30, -20], [30, -20], [30, 20], [-30, 20]];
  const ring = ringToLngLat(local, ORIGIN);
  assert.equal(ring.length, 5);
  assert.deepEqual(ring[0], ring[4]);
  const { toXY } = makeProjection(ORIGIN);
  ring.slice(0, 4).forEach((p, i) => { const [x, y] = toXY(p); assert.ok(Math.abs(x - local[i][0]) < 1e-6 && Math.abs(y - local[i][1]) < 1e-6); });
  assert.deepEqual(ringToLngLat([], ORIGIN), []);
});

test('layers: plot polygon, road edge line and envelope footprint', () => {
  const plot = demoPlot();
  const p = plotFeatures(plot);
  assert.equal(p.features[0].geometry.type, 'Polygon');
  assert.equal(p.features[0].geometry.coordinates[0].length, plot.length + 1);
  assert.deepEqual(plotFeatures(plot.slice(0, 2)).features, []);

  const r = roadFeatures(plot, 3); // the last side runs from the last corner back to the first
  assert.equal(r.features[0].geometry.type, 'LineString');
  assert.deepEqual(r.features[0].geometry.coordinates, [plot[3], plot[0]]);
  assert.deepEqual(roadFeatures(plot, 9).features, []);

  const c = { env: { poly: [[-24, -14], [24, -14], [24, 14], [-24, 14]], blocked: null } };
  const e = envFeatures(c, ORIGIN);
  assert.equal(e.features[0].geometry.coordinates[0].length, 5);
  assert.deepEqual(envFeatures({ env: { ...c.env, blocked: 'no building' } }, ORIGIN).features, [], 'a blocked envelope draws nothing');
  assert.deepEqual(envFeatures(null, ORIGIN).features, []);
  assert.deepEqual(envFeatures(c, undefined).features, []);
});

test('dom: esc escapes < > & " and \'', () => {
  assert.equal(esc('<img src=x onerror="a()">&\''), '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
  assert.equal(esc(5), '5');
});

test('i18n: English and Thai have the same keys and the same placeholders', () => {
  const own = (k) => !k.startsWith('rule.'); // rule-card text is Thai only: English shows the engine text (test/i18n.test.js)
  const ek = Object.keys(en), tk = Object.keys(th).filter(own);
  assert.deepEqual(ek.filter((k) => !(k in th)), [], 'keys missing in Thai');
  assert.deepEqual(tk.filter((k) => !(k in en)), [], 'keys missing in English');
  const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const k of ek) assert.equal(ph(th[k]), ph(en[k]), `placeholders differ in ${k}`);
});

test('i18n: t() fills placeholders and picks the ".1" form for one', () => {
  assert.equal(t('step.of', { n: 2, total: 6 }), 'Step 2 of 6');
  assert.equal(t('cap.plan', { l: 'Typical', a: 900, n: 5 }), 'Road side at the top. Typical: 900 m² per floor, 5 floors like this.');
  assert.match(t('cap.plan', { l: 'Top', a: 800, n: 1 }), /1 floor like this/);
  assert.equal(t('no.such.key'), 'no.such.key');
});

test('i18n: every literal t("key") in the UI source exists', () => {
  for (const f of sourceFiles()) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\bt\('([a-z0-9]+\.[a-zA-Z0-9.]*[a-zA-Z0-9])'/g)) assert.ok(m[1] in en || m[1] in f20en || m[1] in f16en || m[1] in f17en || m[1] in f21en || m[1] in f23en || m[1] in f24en || m[1] in f28en || m[1] in f29en || m[1] in f30en, `${f}: missing key ${m[1]}`);
  }
});

test('format: search finds sample places by name, case does not matter', () => {
  const nameOf = (id) => t('res.' + id + '.name');
  assert.ok(findPlaces('sukhumvit', nameOf).length >= 5);
  assert.deepEqual(findPlaces('EKKAMAI', nameOf).map((p) => p.id), ['ekk']);
  assert.deepEqual(findPlaces('zzz', nameOf), []);
  for (const p of PLACES) assert.ok(`res.${p.id}.name` in en && p.at[0] > 100 && p.at[1] > 13, p.id);
});

test('format: the starting plot is 60 x 40 m with side 0 on the long south side', () => {
  const plot = plotAt(ORIGIN), m = plotMetres(plot);
  assert.equal(plot.length, 4);
  assert.ok(Math.abs(area(m) - 2400) < 1);
  const ls = edgeLengths(m);
  assert.ok(Math.abs(ls[0] - 60) < 0.1 && Math.abs(ls[1] - 40) < 0.1);
  assert.equal(longestSide(m), 0);
});

test('format: rule values, zone facts and the ย.10 check', () => {
  assert.equal(ruleValue({ value: 8, unit: ': 1 (max)' }), '8: 1 (max)');
  assert.equal(ruleValue({ value: 6, unit: 'm (min)' }), '6 m (min)');
  assert.equal(ruleValue({ value: 'text', unit: '' }), 'text');
  assert.ok(isShortValue({ value: 30 }) && !isShortValue({ value: 'FAR = all floor area ÷ site area' }));
  assert.deepEqual(zoneFacts({ ok: true, data: { features: [{ properties: { zone: { value: 'ย.10' }, far: { value: 8 } } }] } }), { code: 'ย.10', far: 8 });
  assert.equal(zoneFacts({ ok: false }), null);
});

test('site: a plot with crossing sides, or under 100 m², gives a reason', () => {
  assert.equal(check(demoPlot()), '');
  const bow = [[100.5850, 13.7195], [100.5856, 13.7200], [100.5856, 13.7195], [100.5850, 13.7200]];
  assert.equal(check(bow), t('s.err.cross'));
  assert.equal(check([[100.5850, 13.7195], [100.5851, 13.7195], [100.5851, 13.7196]]), t('s.err.small'));
  assert.equal(check(bow.slice(0, 2)), t('s.err.min3'));
  assert.ok(selfX([[0, 0], [2, 2], [2, 0], [0, 2]]) && !selfX([[0, 0], [2, 0], [2, 2], [0, 2]]));
});

test('compare: number and difference formatting', () => {
  assert.equal(num(1200), '1,200');
  assert.equal(num(7.5), '7.5');
  assert.equal(num(0.125), '0.13');
  assert.equal(sign(12), '+12');
  assert.equal(sign(-3.5), '−3.5');
  assert.equal(sign(0), '0');
});

test('options: checkItem exists as a function (builds DOM in the browser only)', () => assert.equal(typeof checkItem, 'function'));

test('snap: the plot goes next to the nearest road, long side parallel, road side first', () => {
  const road = [[[-200, 0], [200, 0]]];
  const r = snapRect(road);
  assert.equal(r.ring.length, 4);
  assert.ok(r.clear && r.roadEdge === 0);
  assert.ok(Math.abs(area(r.ring) - 2400) < 1e-6);
  const ys = r.ring.map((p) => p[1]);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)].map(Math.round), [15, 55], 'setback 15 m from the centreline, depth 40 m');
  assert.ok(Math.abs(r.ring[0][1] - r.ring[1][1]) < 1e-9, 'side 0 runs along the road');
  assert.ok(r.ring[2][1] > r.ring[0][1], 'counter-clockwise');
  const south = snapRect([[[-200, 20], [200, 20]]]); // road north of the centre point: the plot goes south of it
  assert.ok(Math.max(...south.ring.map((p) => p[1])) <= 5 + 1e-9);
});

test('snap: a crossing road pushes the plot back; no road gives null', () => {
  const moved = snapRect([[[-200, 0], [200, 0]], [[-200, 18], [200, 18]]]);
  assert.ok(moved.clear);
  assert.ok(Math.min(...moved.ring.map((p) => p[1])) >= 18 + 1e-9, 'moved back in 5 m steps past the second road');
  assert.equal(snapRect([[[-200, 0], [200, 0]], [[0, 10], [0, 100]]]).clear, false, 'a road that cannot be avoided is reported');
  assert.equal(snapRect([]), null);
  assert.equal(snapRect([[[500, 500], [600, 500]]]), null, 'a road over 100 m away is ignored');
});

test('options: "steps back" only when the floors above the ground have different plate sizes', () => {
  assert.equal(stepsBack([{ short: 'G', per: 900 }, { short: '2–24', per: 700 }]), false);
  assert.equal(stepsBack([{ short: 'G', per: 900 }, { short: 'T1', per: 800 }, { short: 'T2', per: 600 }]), true);
  assert.equal(stepsBack([{ short: 'T1', per: 800 }, { short: 'T2', per: 800.5 }]), false);
});

test('compare: the sentence names the bigger option, uses absolute numbers and says "about the same"', () => {
  const o = (GFA, open) => ({ GFA, open, pass: 7, total: 7 });
  const a = meaning({ opts: { A: o(18000, 40), B: o(18067, 40.2) } });
  assert.match(a, /about the same floor area/);
  assert.doesNotMatch(a, /-0|−/);
  const b = meaning({ opts: { A: o(18000, 30), B: o(20000, 45) } });
  assert.match(b, /^Option B gives 2,000 m² \(11%\) more floor area than Option A/);
  assert.match(b, /Option B leaves 15 points more open ground/);
  assert.doesNotMatch(b, /-\d/);
});

test('viewmodel: check text is plain; the envelope has no FAR cap and the FAR line is separate', () => {
  assert.equal(checkText({ op: '==', unit: '', limit: 1, measured: 1, pass: true }), '');
  assert.equal(checkText({ op: '==', unit: 'm²', limit: 10, measured: 10, pass: true }), 'matches');
  assert.equal(checkText({ op: '==', unit: 'm²', limit: 10, measured: 12, pass: false, where: 'row 2' }), 'does not match, row 2');
  assert.match(checkText({ op: '<=', unit: 'm', limit: 23, measured: 30, pass: false }), /30 m \(limit at most 23 m\)/);
  assert.equal(checkText({ ruleId: 'R-PLANE', op: '>=', unit: 'm', limit: 74.7, measured: 80.7, pass: true }), '74.7 m (limit at most 80.7 m)');
  const S = createStore(), st = S.get(), r = compute(toInputs(st)), c = toViewModel(r, { ...st, result: r });
  assert.ok(c.env.farZ > 0 && c.env.hMax > c.env.farZ, 'the envelope is not cut at the FAR line');
  const off = toViewModel(r, { ...st, step: 3, result: r, env: { ...st.env, far: false } });
  assert.equal(off.env.farZ, null);
  // the label shows the real legal top, not the display cap
  const hLaw = Math.max(...c.env.poly.map((q) => 2 * (r.envelopes[1].plane.nx * q[0] + r.envelopes[1].plane.ny * q[1] + r.envelopes[1].plane.c)));
  assert.ok(Math.abs(c.env.hLaw - hLaw) < 1e-6 && c.env.hLaw >= c.env.hMax, 'hLaw is the uncapped road-plane top');
  assert.equal(toViewModel(r, { ...st, step: 3, result: r, env: { ...st.env, roadPlane: false } }).env.hLaw, Infinity);
  const pl = r.envelopes[1].plane;
  for (const k of ['A', 'B']) for (const row of c.opts[k].rows) assert.ok(row.z1 <= Math.max(...c.env.z) + 1e-6 && row.z1 <= Math.min(...row.poly.map((p) => 2 * (pl.nx * p[0] + pl.ny * p[1] + pl.c))) + 1e-6, `${k} ${row.short} is inside the envelope`);
});

test('store: the tool starts empty, and reset makes the live pipeline compute again', () => {
  const S = createStore();
  assert.equal(S.get().tool, '');
  const sent = []; const eng = { compute: (i) => sent.push(i) };
  startLive(S, eng);
  S.set({ roadWidth: 12 }); S.reset();
  assert.equal(sent.length, 3, 'start, change, reset');
});

// ---------- static scan: what the CSP forbids, and what must stay lazy ----------
const ROOT = new URL('../', import.meta.url);
function walk(dir) {
  return readdirSync(dir).flatMap((f) => { const p = new URL(f + (statSync(new URL(f, dir)).isDirectory() ? '/' : ''), dir); return p.pathname.endsWith('/') ? walk(p) : [p]; });
}
function sourceFiles() {
  return [...walk(new URL('src/ui/', ROOT)), ...walk(new URL('src/scene/', ROOT)), new URL('src/main.js', ROOT)]
    .filter((u) => /\.js$/.test(u.pathname) && !u.pathname.includes('/lang/')).map((u) => u.pathname);
}
const scanned = () => [...sourceFiles(), new URL('index.html', ROOT).pathname];

test('CSP: no style attribute, no setAttribute("style"), no inline script, no eval or new Function', () => {
  const files = scanned();
  assert.ok(files.length > 15, 'the scan found the UI files');
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, / style="/, `${f}: style attribute`);
    assert.doesNotMatch(src, /setAttribute\(\s*['"]style['"]/, `${f}: setAttribute('style')`);
    assert.doesNotMatch(src, /\beval\s*\(|new Function\s*\(/, `${f}: eval or new Function`);
    assert.doesNotMatch(src, /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/, `${f}: raw HTML insertion`);
    if (f.endsWith('.html')) assert.doesNotMatch(src, /<script(?![^>]*\bsrc=)[^>]*>|<style|onclick=|javascript:/i, `${f}: inline script or style`);
  }
});

test('lazy loading: terra-draw is only imported dynamically, and Thai text only by dynamic import', () => {
  for (const f of scanned()) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /^import[^;]*from\s+['"]terra-draw/m, `${f}: static terra-draw import`);
    assert.doesNotMatch(src, /^import[^;]*lang\/th\.js/m, `${f}: static Thai import`);
  }
  assert.match(readFileSync(new URL('src/scene/draw.js', ROOT), 'utf8'), /import\('terra-draw'\)/);
  assert.match(readFileSync(new URL('src/ui/i18n.js', ROOT), 'utf8'), /import\('\.\/lang\/th\.js'\)/);
});

test('hosts: the UI source names no web host except those the app is allowed to use', async () => {
  const { RUNTIME_HOSTS } = await import('../src/config.js');
  for (const f of scanned()) {
    for (const m of readFileSync(f, 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) assert.ok(RUNTIME_HOSTS.includes(m[1].toLowerCase()) || m[1] === 'www.w3.org' /* the SVG namespace name, never fetched */, `${f}: ${m[1]}`);
  }
});

test('FEAT-02: removing a corner keeps the road side on the same wall', () => {
  assert.equal(remapRoadEdge(3, 1, 5), 2); // after the removed corner: shifts down
  assert.equal(remapRoadEdge(0, 2, 5), 0); // before: unchanged
  assert.equal(remapRoadEdge(2, 2, 5), 1); // the removed side: moves to the corner before
  assert.equal(remapRoadEdge(0, 0, 5), 0); // wraps to the last side, then stays in range
  assert.equal(remapRoadEdge(4, 4, 5), 3);
  for (let n = 4; n < 8; n++) for (let i = 0; i < n; i++) for (let re = 0; re < n; re++) assert.ok(remapRoadEdge(re, i, n) < n - 1);
});

test('FEAT-02: corner fields reject empty, text and out-of-range values', () => {
  assert.equal(parseCoord('', 0), null);
  assert.equal(parseCoord('abc', 1), null);
  assert.equal(parseCoord('181', 0), null);
  assert.equal(parseCoord('91', 1), null);
  assert.equal(parseCoord('100.5', 0), 100.5);
  assert.equal(parseCoord('-13.7', 1), -13.7);
});

// FEAT-12: rule-check text follows the language; empty and error states; hash precision
import { checkLabel } from '../src/ui/checks.js';
import { setLang } from '../src/ui/i18n.js';
import { problemOf } from '../src/state/problem.js';
import { toHash, fromHash } from '../src/state/store.js';

test('checks: every engine label of a real design has a Thai text; checkText follows the language', async () => {
  const S = createStore(), st = S.get(), r = compute(toInputs(st));
  const checks = r.designs.flatMap((d) => d.checks);
  assert.ok(checks.length > 10);
  // all three building types, so the use, parking and EIA rows are covered
  for (const type of ['office', 'hotel']) checks.push(...compute(toInputs({ ...st, intent: { ...st.intent, type } })).designs.flatMap((d) => d.checks));
  const globalDoc = globalThis.document; globalThis.document = /** @type {any} */ ({ documentElement: {} });
  try {
    for (const c of checks) assert.equal(checkLabel(c) !== '' && !/\{\w+\}/.test(checkLabel(c)), true, c.label);
    await setLang('th');
    const left = checks.filter((c) => /^[\x20-\x7E²×–-]+$/.test(checkLabel(c)) && !/^(R-)/.test(checkLabel(c)));
    assert.deepEqual([...new Set(left.map((c) => c.label))], [], 'labels still English in Thai mode');
    assert.equal(checkText({ op: '==', unit: 'm²', limit: 10, measured: 10, pass: true }), th['ck.matches']);
    assert.equal(checkText({ op: '>=', unit: 'cars', limit: 5, measured: 4, pass: false, where: 'floor 3, plot side 2' }), '4 คัน (เกณฑ์อย่างน้อย 5 คัน), ชั้น 3, ด้านที่ 2 ของแปลง');
    assert.equal(checkLabel({ label: 'Not a known sentence' }), 'Not a known sentence');
  } finally { await setLang('en'); globalThis.document = globalDoc; }
  assert.equal(checkLabel({ label: 'Total floor area within the limit (FAR 7.98 : 1)' }), 'Total floor area within the limit (FAR 7.98 : 1)');
});

test('state: problemOf names the blocking problem', () => {
  const ok = { plot: [1, 2, 3], roadEdge: 0, result: { ok: true, warnings: [] } };
  assert.equal(problemOf(ok), '');
  assert.equal(problemOf({ ...ok, plot: [] }), '');
  assert.equal(problemOf({ ...ok, roadEdge: 3 }), 'road');
  assert.equal(problemOf({ ...ok, result: { ok: true, warnings: [{ code: 'NO_ROAD' }] } }), 'road');
  assert.equal(problemOf({ ...ok, result: { ok: false, error: 'x', crashed: true } }), 'crash');
  assert.equal(problemOf({ ...ok, result: { ok: false, error: 'bad ring' } }), 'engine');
});

test('state: the hash keeps 7 decimals, so a reloaded plot has the same area', () => {
  const st = createStore().get(), back = fromHash(toHash(st)).plot;
  const a0 = area(plotMetres(st.plot)), a1 = area(plotMetres(back));
  assert.ok(Math.abs(a0 - a1) / a0 < 0.0005, `${a0} vs ${a1}`);
});
