// @ts-check
// FEAT-35: shows what is realistic on this plot. Each finding says what does not fit, why, what is realistic, and has buttons that fix it.
import { h, icon, chip, fmt, announce } from '../dom.js';
import { t, getLang } from '../i18n.js';
import { CATALOGUE } from '../../engine/program/catalog.js';
import { buildSpace, normalise, switchType, floorLabel } from '../../engine/program/program.js';

/** @typedef {import('../../engine/p3.d.ts').Finding} Finding @typedef {import('../../engine/p3.d.ts').Fix} Fix */
/** Text values in the chosen language: numbers get separators, ids become names. @param {Record<string, any>} v */
export function vars(v) {
  /** @type {Record<string, any>} */ const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = k === 'name' ? (v.custom ? x : t(x)) : k === 'type' || k === 'to' ? t('i.type.' + x) : k === 'unit' ? t('unit.' + x) : k === 'floor' ? floorLabel(+x) : typeof x === 'number' && k !== 'n' ? fmt(x, Number.isInteger(x) ? 0 : 1) : x;
  if (v.type) { o.units = t('fz.units.' + v.type); o.what = t('fz.a.' + v.type); }
  return o;
}
/** New building type: goals and spaces of the old type that make no sense in the new one go; the user's own spaces stay. @param {import('../../state/store.js').State} st @param {string} type */
export function typePatch(st, type) {
  if (type === st.intent.type) return {};
  const own = st.program?.spaces.some((s) => s.custom);
  return { intent: { ...st.intent, type, target: 0, ...(type === 'retail' && st.intent.floors > 7 ? { floors: 5 } : {}) }, program: own ? switchType(/** @type {any} */ (st.program), /** @type {any} */ (type), st.intent.floors) : null };
}
/** The state change of one fix button. @param {import('../../state/store.js').State} st @param {any} c view model @param {Fix} f */
export function fixPatch(st, c, f) {
  if (f.intent) return f.intent.type ? typePatch(st, String(f.intent.type)) : { intent: { ...st.intent, ...f.intent } };
  const x = f.space, p = st.program ?? c?.program; if (!x || !p) return {};
  let spaces = p.spaces;
  if (x.drop) spaces = spaces.filter((/** @type {any} */ s) => s.id !== x.id);
  else if (x.add) { const e = CATALOGUE[/** @type {'condo'} */ (st.intent.type)].find((y) => y.id === x.id); if (e && !spaces.some((/** @type {any} */ s) => s.id === x.id)) spaces = [...spaces, buildSpace(e, st.intent.floors)]; }
  else spaces = spaces.map((/** @type {any} */ s) => (s.id !== x.id ? s : { ...s, ...(x.areaM2 !== undefined ? { areaM2: x.areaM2, w: undefined, d: undefined } : {}), ...(x.qty !== undefined ? { qty: x.qty } : {}), ...(x.floor !== undefined ? { floors: { mode: 'one', list: [x.floor] } } : {}) }));
  return { program: normalise({ ...p, type: st.intent.type, spaces }) };
}
const ICON = { stop: 'x', warn: 'alert', ok: 'check', info: 'info' }, ORDER = ['stop', 'warn', 'info', 'ok'];

/** One finding as a list item. @param {Finding} f @param {(x: Fix) => void} run */
const item = (f, run) => h('li', { class: 'fz fz-' + f.level }, h('span', { class: 'ck' }, icon(ICON[f.level], 18)),
  h('div', {}, h('b', {}, t('fz.' + f.id, vars(f.v))), h('p', {}, t(`fz.${f.id}.why`, vars(f.v))),
    f.fixes.length ? h('div', { class: 'row' }, f.fixes.map((x) => h('button', { type: 'button', class: 'btn sm', onclick: () => run(x) }, t('fz.fix.' + x.id, vars({ ...f.v, ...x.v }))))) : null),
  f.level === 'ok' ? null : chip(t('fz.kind.' + f.kind), f.kind === 'law' ? 'fail' : f.kind === 'practice' ? 'info' : 'assumed'));

/** Mount a findings panel. Returns an update function. @param {HTMLElement} el @param {import('../app.js').Ctx} ctx @param {{ max?: number }} [o] */
export function mount(el, ctx, { max = 4 } = {}) {
  let key = '';
  const run = (/** @type {Fix} */ f) => {
    if (f.step) { ctx.go(f.step); return; }
    ctx.store.set(/** @type {any} */ (fixPatch(ctx.store.get(), ctx.vm(), f))); announce(t('fz.done'));
  };
  return (/** @type {any} */ c) => {
    const list = /** @type {Finding[]} */ ([...(c?.findings ?? [])]).sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level)), k = getLang() + JSON.stringify(list);
    el.hidden = !list.length; if (k === key) return; key = k;
    const bad = list.filter((f) => f.level === 'stop' || f.level === 'warn').length, stop = list.some((f) => f.level === 'stop'), rest = list.slice(max);
    el.className = 'card fz-card' + (stop ? ' is-stop' : bad ? ' is-warn' : '');
    el.replaceChildren(h('h3', { class: 'card-t' }, t(stop ? 'fz.t.stop' : bad ? 'fz.t.warn' : 'fz.t.ok')), h('ul', { class: 'fz-list', role: 'status' }, list.slice(0, max).map((f) => item(f, run))),
      ...(rest.length ? [h('details', { class: 'more' }, h('summary', {}, t('fz.more', { x: rest.length })), h('ul', { class: 'fz-list' }, rest.map((f) => item(f, run))))] : []));
  };
}

/** What the user asked for against what the plan holds: one row per space. @param {any} o the design @param {any} program @returns {{ id: string, name: string, custom: boolean, asked: number, got: number, areaM2: number, floors: number[] }[]} */
export function askedGot(o, program) {
  const lay = o?.layout; if (!lay || !program) return [];
  const n = lay.map.length;
  return program.spaces.map((/** @type {any} */ s) => {
    const on = s.floors.mode === 'all' ? lay.map.map((/** @type {any} */ _, /** @type {number} */ i) => i) : [...new Set(s.floors.list.map((/** @type {number} */ x) => Math.min(x, n - 1)))];
    let asked = 0, got = 0;
    for (const i of on) { const f = lay.floors[lay.map[i]]?.fit?.find((/** @type {any} */ x) => x.id === s.id); asked += f ? f.asked : Math.max(1, s.qty); got += f ? f.got : 0; }
    return { id: s.id, name: s.name, custom: s.custom, asked, got: Math.min(got, asked), areaM2: s.areaM2, floors: on };
  });
}
