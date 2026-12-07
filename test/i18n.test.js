// FEAT-12: engine text shown in Thai. Notes, floor-table rows, rule cards and refusal reasons need a key, no open {placeholder}, and a fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULESET } from '../src/engine/rules/bkk-2556-y10.js';
import { compute } from '../src/engine/index.js';
import { floorTable } from '../src/engine/designs/table.js';
import { setLang } from '../src/ui/i18n.js';
import { noteText, rowLabel, engineText, roadClass } from '../src/ui/checks.js';
import { ruleView } from '../src/ui/views/rules.js';
import { demoPlot, toInputs, createStore } from '../src/state/store.js';

globalThis.document = { documentElement: {} };
const OPEN = /\{\w+\}/;
const designs = () => {
  const st = createStore().get();
  const r = compute({ ...toInputs({ ...st, plot: demoPlot() }) });
  assert.ok(r.ok);
  return r.designs;
};

test('FEAT-12: every note code and floor-table row renders without an open placeholder in both languages', async () => {
  const ds = designs(), notes = ds.flatMap((d) => d.notes);
  notes.push({ code: 'USE_CAP', text: 'x', v: { road: 12, stn: 500, type: 'office', max: 10000 } }, { code: 'USE_CAP', text: 'x', v: { road: 12, stn: 500, type: 'hotel', max: 80 } },
    { code: 'PARKING_SHORT', text: 'x', v: { n: 100, need: 140 } });
  for (const l of ['en', 'th']) {
    await setLang(l);
    for (const n of notes) assert.doesNotMatch(noteText(n), OPEN, `${l} ${n.code}`);
    for (const d of ds) for (const r of floorTable(d).rows) assert.doesNotMatch(rowLabel(r), OPEN, `${l} ${r.label}`);
  }
  await setLang('th');
  assert.match(rowLabel({ label: 'x', from: 0, to: 0, count: 1, use: 'lobby' }), /^ชั้นล่าง/);
  assert.match(rowLabel({ label: 'x', from: -1, to: -3, count: 3, use: 'basement' }), /^ชั้นใต้ดิน 1–3/);
  assert.match(rowLabel({ label: 'x', from: 1, to: 23, count: 23, use: 'residential' }), /^ชั้น 2–24/);
});

test('a plot outside Bangkok is refused with a clear text in both languages', async () => {
  const i = toInputs({ ...createStore().get(), plot: demoPlot() }), far = compute({ ...i, plot: i.plot.map(([x, y]) => [x - 174, y + 27]) });
  assert.equal(far.ok, false);
  for (const l of ['en', 'th']) { await setLang(l); assert.match(engineText(far.error), l === 'en' ? /outside Bangkok, and/ : /นอกกรุงเทพ/); }
});

test('FEAT-12: an unknown note code and an unknown row use fall back to the English text', async () => {
  await setLang('th');
  assert.equal(noteText({ code: 'NEW_CODE', text: 'English text' }), 'English text');
  assert.equal(rowLabel({ label: 'Roof (plant)' }), 'Roof (plant)');
  assert.equal(engineText('Something new.'), 'Something new.');
  assert.equal(roadClass('weird'), 'weird');
});

test('FEAT-12: every rule card has Thai text (name, value, unit, note) without an open placeholder', async () => {
  await setLang('th');
  for (const r of RULESET.rows) {
    const v = ruleView(r);
    for (const [k, s] of Object.entries(v)) assert.doesNotMatch(String(s), OPEN, `${r.id} ${k}`);
    assert.doesNotMatch(v.name, /^[A-Za-z]/, `${r.id} name is still English`);
    if (r.note) assert.notEqual(v.note, r.note, `${r.id} note`);
    if (typeof r.value === 'string' && r.value) assert.notEqual(v.value, r.value, `${r.id} value`);
  }
});

test('FEAT-12: engine refusal reasons are translated, joined reasons too', async () => {
  const sample = ['The plot is smaller than 100 square metres.', 'The plot needs at least 3 corners.', 'The plot outline crosses itself.',
    'The road is 8 m wide. A tall or very large building needs a road at least 10 m wide. The plot side on the road is 9 m. It must be at least 12 m.',
    'Floor area above 30,000 m² needs a road at least 18 m wide.'];
  await setLang('th');
  for (const s of sample) { const o = engineText(s); assert.notEqual(o, s); assert.doesNotMatch(o, OPEN); assert.doesNotMatch(o, /[a-z]{4}/); }
  await setLang('en');
  for (const s of sample) assert.equal(engineText(s), s);
});
