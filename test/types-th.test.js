// FEAT-23/27: every engine sentence for the five building types in zones ย.10, พ.3, ย.5 (preview) and ย.8 shows as Thai in Thai mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../src/engine/index.js';
import { applicableRules } from '../src/engine/rules/applicable.js';
import { setLang } from '../src/ui/i18n.js';
import { checkLabel, noteText, engineText, useRuleText } from '../src/ui/checks.js';
import { demoPlot, toInputs, createStore } from '../src/state/store.js';

globalThis.document = { documentElement: {} };
const TYPES = ['condo', 'office', 'hotel', 'retail', 'mixed'], ZONES = ['ย.10', 'พ.3', 'ย.5', 'ย.8'];
const OK = /\b(FAR|OSR|ROW|EIA|MR33|m|km)\b/g; // allowed Latin: technical names and the units m, km
const latin = (/** @type {string} */ s) => s.replace(OK, '').match(/[A-Za-z]{2,}/g);
const OPEN = /\{\w+\}/;

/** @param {string} type @param {string} zone @param {number} road */
function run(type, zone, road) {
  const st = createStore().get();
  const r = compute(toInputs({ ...st, plot: demoPlot(), zone, roadWidth: road, intent: { ...st.intent, type: /** @type {any} */ (type) } }));
  assert.ok(r.ok, `${type} ${zone}`);
  return r;
}

test('FEAT-23/27: check rows, notes and zone use rules have Thai text for every type and zone', async () => {
  await setLang('th');
  const bad = [];
  let n = 0;
  const seen = (/** @type {string} */ where, /** @type {string} */ out) => { n++; if (OPEN.test(out) || latin(out)) bad.push(`${where}: ${out}`); };
  for (const type of TYPES) for (const zone of ZONES) for (const road of [30, 12]) {
    const r = run(type, zone, road), at = `${type} ${zone} ${road}`;
    for (const d of r.designs) {
      for (const c of d.checks) seen(at, checkLabel(c));
      for (const n of d.notes) seen(at, noteText(n));
    }
    for (const w of r.warnings) if (w.code !== 'ZONE_PREVIEW' && w.code !== 'ZONE_DEFAULT') seen(at, noteText(w));
    for (const row of applicableRules({ buildingType: type, zone, rowM: road })) if (/^R-USE/.test(row.id) && zone !== 'ย.10') { seen(at + ' ' + row.id, useRuleText(String(row.value))); seen(at + ' ' + row.id, useRuleText(row.note ?? '')); }
  }
  assert.deepEqual([...new Set(bad)], []);
  assert.ok(n > 500, `only ${n} strings checked`);
});

test('FEAT-23/27: a zone the app cannot check gives a Thai reason; English mode keeps the engine text', async () => {
  const st = createStore().get(), r = compute(toInputs({ ...st, plot: demoPlot(), zone: 'อ.1' }));
  assert.equal(r.ok, false);
  await setLang('th');
  const o = engineText(/** @type {string} */ (r.error));
  assert.ok(!latin(o) && o.includes('อ.1') && !OPEN.test(o), o);
  await setLang('en');
  assert.equal(engineText(/** @type {string} */ (r.error)), r.error);
});
