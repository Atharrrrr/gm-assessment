// FEAT-18: the agent-readable JSON export and the static rule-set file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, toInputs } from '../src/state/store.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { compute } from '../src/engine/index.js';
import { reportJson } from '../src/ui/views/compare.js';
import { setLang } from '../src/ui/i18n.js';
import { RULESET } from '../src/engine/rules/bkk-2556-y10.js';
import { ruleSetJson } from '../vite.config.js';

const build = () => { const st = createStore().get(), r = compute(toInputs(st)); return { st, c: toViewModel(r, { ...st, result: r }) }; };

test('FEAT-18: reportJson has rules, envelope, checks and notes, and round-trips as plain JSON', () => {
  const { st, c } = build(), j = reportJson(st, c), s = JSON.stringify(j);
  assert.equal(j.schema, 'dina/1');
  assert.equal(j.ruleSetUrl, '/rules/bkk-2556-y10.v1.json');
  assert.ok(j.rules.length > 0 && j.rules.every((r) => r.id && 'article' in r && 'url' in r && r.applies));
  for (const k of ['regime', 'blocked', 'top_drawn_m', 'top_legal_m', 'far_line_m', 'max_floor_area_m2', 'volume_m3']) assert.ok(k in j.envelope, k);
  for (const k of ['A', 'B']) {
    assert.ok(j.options[k].checks.length > 0 && j.options[k].checks.every((x) => 'id' in x && 'measured' in x && 'limit' in x && 'unit' in x && 'pass' in x));
    assert.ok(Array.isArray(j.options[k].notes));
  }
  assert.doesNotMatch(s, /NaN|Infinity/);
  assert.equal(JSON.stringify(JSON.parse(s)), s);
});

test('FEAT-17: the JSON lists C when the engine gives it, and leaves it out when it does not', () => {
  const { st, c } = build();
  if (c.opts.C) {
    const o = reportJson(st, c).options.C;
    assert.ok(o.checks.length > 0 && o.GFA > 0 && Array.isArray(o.notes));
  }
  c.opts.C = null;
  assert.deepEqual(Object.keys(reportJson(st, c).options), ['A', 'B']);
});

globalThis.document ??= { documentElement: {} };
test('FEAT-18: machine text stays English when the UI is Thai', async () => {
  const { st, c } = build();
  await setLang('th');
  try {
    const j = reportJson(st, c);
    assert.equal(j.options.A.checks[0].label, c.opts.A.checks[0].raw.label);
    assert.doesNotMatch(JSON.stringify({ o: j.options, e: j.envelope }), /[฀-๿]/);
  } finally { await setLang('en'); }
});

test('FEAT-18: the static rule set equals RULESET and holds no local path', () => {
  const txt = ruleSetJson(), j = JSON.parse(txt);
  assert.equal(j.schema, 'dina-ruleset/1');
  assert.deepEqual(j.rows, JSON.parse(JSON.stringify(RULESET.rows)));
  assert.match(j.disclaimer, /not legal advice/i);
  assert.ok(!txt.includes('/home/'));
});
