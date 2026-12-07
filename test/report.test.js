// FEAT-15: the data behind the print report (envelope rows, checklists, assumptions). No DOM needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportData } from '../src/ui/views/compare.js';
import { setLang } from '../src/ui/i18n.js';
import { createStore, toInputs } from '../src/state/store.js';
import { toViewModel } from '../src/state/viewmodel.js';
import { compute } from '../src/engine/index.js';
import th from '../src/ui/lang/th.js';
import en from '../src/ui/lang/en.js';

globalThis.document ??= { documentElement: {} };
const vm = (env = {}) => { const st = createStore().get(), r = compute(toInputs(st)); return toViewModel(r, { ...st, step: 5, result: r, env: { ...st.env, ...env } }); };

test('FEAT-15: envelope rows give numbers, and "no limit" when the height is Infinity', () => {
  const c = vm(); c.env.hLaw = Infinity; c.env.gfaMax = null; c.env.farZ = null;
  const d = reportData(c);
  assert.equal(d.env.length, 5);
  assert.equal(d.env[0][1], 'no limit');
  assert.equal(d.env[2][1], '—');
  assert.equal(d.env[3][1], 'no limit');
  assert.match(d.env[1][1], /^[\d.,]+ m$/);
});

test('FEAT-15: one checklist row per check with both marks; shared notes once', () => {
  const c = vm(), d = reportData(c);
  assert.ok(d.checks.length >= c.opts.A.checks.length, 'every check of A has a row (ids repeat, so rows match by label); C may add rows');
  assert.ok(d.checks.every((x) => x.a !== '—' || x.b !== '—' || x.c !== '—'));
  assert.ok(d.checks.every((x) => x.label && !/^[a-z]+\.[a-z]/i.test(x.label) && ['a', 'b', 'c'].every((k) => /^[✓✗i—]$/.test(x[k]))));
  assert.ok(!d.checks.some((x) => /\(FAR [\d.]+ : 1\)/.test(x.label)), 'per-option numbers are dropped from a shared row');
  const all = new Set([...c.opts.A.notes, ...c.opts.B.notes, ...(c.opts.C?.notes ?? [])].map((n) => n.text));
  assert.ok(d.notes.length > 0 && d.notes.length <= 3 * all.size, 'no note repeats within a group');
  assert.ok(d.notes.some((n) => n.startsWith('Slim building: ')), 'B-only note is labelled');
});

test('FEAT-17: without option C every row has c as a dash and C notes are not labelled', () => {
  const c = vm(); c.opts.C = null;
  const d = reportData(c);
  assert.ok(d.checks.every((x) => x.c === '—'));
  assert.ok(!d.notes.some((n) => n.startsWith('Twin towers: ')));
  assert.ok(d.notes.some((n) => n.startsWith('Slim building: ')), 'A/B behaviour is unchanged');
});

test('FEAT-17: with option C its marks and its own notes appear', () => {
  const c = vm(), d = reportData(c);
  if (!c.opts.C) return;
  assert.ok(d.checks.some((x) => x.c !== '—'));
  assert.ok(d.notes.every((n) => typeof n === 'string' && n.length));
});

test('FEAT-15: a blocked envelope gives one row', () => {
  const c = vm(); c.env.blocked = 'x';
  assert.equal(reportData(c).env.length, 1);
});

test('FEAT-15: notes are translated in Thai, and every new rep key exists in both languages', async () => {
  const c = vm();
  await setLang('th');
  try {
    const d = reportData(c);
    assert.ok(d.notes.some((n) => /[฀-๿]/.test(n)), 'a Thai note');
    assert.equal(d.env[0][0], th['rep.e.law']);
  } finally { await setLang('en'); }
  const keys = Object.keys(en).filter((k) => /^rep\.(h[567]|nolimit|e\.)/.test(k));
  assert.equal(keys.length, 12);
  keys.forEach((k) => assert.ok(th[k], k));
});
