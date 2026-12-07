// @ts-check
// FEAT-08 / FEAT-36: step 5. One proposal: the design that uses the plot best, what it gives against what was asked, its rule checks and its floors. The other shapes stay one click away.
import { h, icon, chip, fmt } from '../dom.js';
import { t } from '../i18n.js';
import { checkLabel, noteText, rowLabel, engineText } from '../checks.js';
import { checkText } from '../../state/viewmodel.js';
import { floorLabel, formatFloors } from '../../engine/program/program.js';
import * as findings from './findings.js'; // FEAT-35

/** The FAR limit from the rule table (zone ย.10 says 8). @param {any} c */
const farLimit = (c) => Number(c.rules.find((/** @type {any} */ r) => r.id === 'R-FAR')?.value) || 8;
export const kpi = (/** @type {string} */ l, /** @type {string} */ v, /** @type {string=} */ u) => h('div', { class: 'kpi' }, h('span', { class: 'lbl' }, l), h('b', {}, v, u ? h('small', {}, ' ' + u) : null));
/** One check line: pass, fail or info. Text comes from the engine check (`raw`) so it follows the language. @param {{ label: string, text: string, pass: boolean, info: boolean, raw?: any }} k */
export const checkItem = (k) => (k.raw && (k = { ...k, label: checkLabel(k.raw), text: checkText(k.raw) }), h('li', { class: k.info ? 'info' : k.pass ? 'ok' : 'bad' }, h('span', { class: 'ck' }, icon(k.info ? 'info' : k.pass ? 'check' : 'x', 16)),
  h('div', {}, h('b', {}, k.label), k.text ? h('small', {}, k.text) : null), k.info ? chip(t('chip.info'), 'info') : chip(t(k.pass ? 'chip.pass' : 'chip.fail'), k.pass ? 'pass' : 'fail')));

const KEYS = ['A', 'B', 'C'];
/** Homes, rooms, offices or shops of a design: the number people care about most. @param {any} o @param {string} type @returns {[string, string, string]} label, value, unit */
export const mainCount = (o, type) => (type === 'office' || type === 'retail' ? [t('pp.net.' + type), fmt(o.layout?.totals.sellableM2 ?? o.GFA), 'm²'] : [t('layout.w.' + type), fmt(o.units), '']);
/** The four numbers of a proposal. @param {any} o @param {string} type */
export function kpis(o, type) {
  const [l, v, u] = mainCount(o, type);
  return h('div', { class: 'kpis4' }, kpi(l, v, u), kpi(t('k.gfa'), fmt(o.GFA), 'm²'), kpi(t('k.floors'), `${fmt(o.floors)} / ${fmt(o.height)}`, 'm'), kpi(t('pp.eff'), o.layout ? fmt(100 * o.layout.totals.efficiency) : '–', '%'));
}

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, ctx) {
  const { store } = ctx;
  const hero = h('section', { class: 'card pp' }), fz = h('section', {}), fzUp = findings.mount(fz, ctx, { max: 3 }), detail = h('div', { class: 'detail' });
  const cards = h('div', { class: 'cards', role: 'radiogroup', 'aria-label': t('o.pick') }), cardEls = /** @type {Record<string, any>} */ ({});
  KEYS.forEach((k) => {
    const body = h('div');
    cardEls[k] = { body, input: h('input', { type: 'radio', name: 'opt', value: k, onchange: () => store.set({ opt: k, optPicked: true, floor: null }) }) };
    cards.append(h('label', { class: 'card opt opt-' + k }, cardEls[k].input, body));
  });
  const other = h('details', { class: 'more pp-other' }, h('summary', {}, t('pp.other')), h('p', { class: 'hint' }, t('pp.other.t')), cards);
  el.append(hero, fz, detail, other);
  let openSet = new Set(['ask', 'checks']);
  /** A fold that stays open or closed when the numbers change. */
  const fold = (/** @type {string} */ id, /** @type {string} */ sum, /** @type {any[]} */ ...kids) => h('details', { class: 'more', open: openSet.has(id), ontoggle: (/** @type {any} */ e) => { if (e.target.open) openSet.add(id); else openSet.delete(id); } }, h('summary', {}, sum), kids);
  return (/** @type {import('../../state/store.js').State} */ st, /** @type {any} */ c) => {
    fzUp(c);
    const o = c?.opts[st.opt], type = st.intent.type;
    hero.hidden = detail.hidden = other.hidden = !o;
    if (!c) { hero.hidden = false; hero.replaceChildren(t('r.nodraw')); return; }
    if (!o) { // nothing sensible fits: the findings above say why and how to fix it
      if (!c.findings.some((/** @type {any} */ f) => f.level === 'stop')) { hero.hidden = false; hero.replaceChildren(h('p', { class: 'inline-warn' }, icon('alert', 16), ' ', c.missing?.[st.opt] ? engineText(c.missing[st.opt]) : t('err.nofit'))); }
      return;
    }
    const all = o.pass === o.total, mine = st.opt === c.best;
    const show = (/** @type {string} */ v) => store.set({ view: v });
    hero.replaceChildren(
      h('div', { class: 'cardhead' }, h('span', { class: 'sw', style: 'background:' + o.color }), h('b', {}, t('pp.name.' + o.key)), c.zone?.useChecked === false ? chip(t('f23.chip.part', { a: o.pass, b: o.total }), 'assumed') : chip(t('o.checks', { a: o.pass, b: o.total }), all ? 'pass' : 'fail')),
      h('p', { class: 'hint' }, t(mine ? 'pp.why' : 'pp.picked'), ' ', t('pp.blurb.' + o.key)), kpis(o, type),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => show(st.view === 'plan' ? '3d' : 'plan') }, icon(st.view === 'plan' ? 'condo' : 'draw', 16), t(st.view === 'plan' ? 'o.show3d' : 'pp.plan')),
        mine ? null : h('button', { type: 'button', class: 'btn', onclick: () => store.set({ optPicked: false, opt: c.best, floor: null }) }, t('pp.back'))));
    const total = o.rows.reduce((/** @type {number} */ a, /** @type {any} */ r) => a + r.total, 0), ask = findings.askedGot(o, c.program), T = o.layout?.totals;
    const abc = T ? [T.sellableM2, T.spacesM2, T.coreM2 + T.corridorM2].map(Math.round) : [];
    const split = T && [...abc, Math.max(0, abc.reduce((l, x) => l - x, Math.round(o.GFA)))]; // the rest is storage, services and spare space, so the parts add up to the total
    const unitRows = T ? Object.entries(T.units).filter(([, n]) => n).map(([k, n]) => [t('unit.' + k), fmt(n), t('o.avg', { a: fmt(T.unitArea[k] / n) })]) : [];
    const key = JSON.stringify([c.best, st.opt, type, o.GFA, o.units, ask, document.documentElement.lang, o.checks.map((/** @type {any} */ x) => x.pass), unitRows]); // built again only when a number changes, so folds and focus stay
    if (detail.dataset.k !== key) {
      detail.dataset.k = key;
      detail.replaceChildren(
        c.env.blocked ? h('p', { class: 'inline-warn' }, icon('alert', 16), ' ', engineText(c.env.blocked)) : '', // replaceChildren prints null as text
        fold('ask', t('pp.ask'), h('ul', { class: 'ask' }, unitRows.map(([a, b, x]) => h('li', { class: 'ok' }, h('span', { class: 'ck' }, icon('check', 14)), h('span', {}, a), h('b', { class: 'mono' }, '× ' + b), h('small', {}, x))),
          ask.map((x) => h('li', { class: x.got >= x.asked ? 'ok' : 'bad' }, h('span', { class: 'ck' }, icon(x.got >= x.asked ? 'check' : 'alert', 14)), h('span', {}, x.custom ? x.name : t(x.name)), h('b', { class: 'mono' }, x.got >= x.asked ? `× ${fmt(x.got)}` : t('g.part', { a: x.got, b: x.asked })),
            h('small', {}, `${fmt(x.areaM2)} m² · ${x.floors.length === o.floors && o.floors > 1 ? t('f28.fl.all') : x.floors.length === 1 ? t('f28.fl.n', { l: floorLabel(x.floors[0]) }) : t('f28.fl.s', { l: formatFloors(x.floors) })}`)))),
          split ? h('p', { class: 'hint' }, t('pp.split', { a: fmt(split[0]), b: fmt(split[1]), c: fmt(split[2]), e: fmt(split[3]), g: fmt(Math.round(o.GFA)), d: fmt(T.daylitPct) })) : null),
        fold('checks', t('pp.checks', { a: o.pass, b: o.total }), h('ul', { class: 'checklist' }, o.checks.map(checkItem))),
        fold('more', t('pp.numbers'), h('dl', { class: 'dl' },
          ...[[t('k.gfa.full'), `${fmt(o.GFA)} m²`, t('k.gfa.t')], [t('k.far'), t('k.far.v', { a: fmt(o.FAR, 2), b: fmt(farLimit(c), 2) }), t('k.far.t')],
            [t('k.park'), t('o.park.v', { a: fmt(o.parkProv), b: fmt(o.parkReq) }), ''], [t('k.open2'), t('o.open.v', { a: fmt(o.open, 1), b: fmt(o.openReq, 1) }), '']]
            .flatMap(([a, b, x]) => [h('dt', {}, a), h('dd', { class: 'mono' }, b, x ? h('small', {}, x) : null)]))),
        fold('sched', t('o.sched'),
          h('table', { class: 'sched' }, h('caption', { class: 'sr' }, t('o.sched.cap')),
            h('thead', {}, h('tr', {}, ['o.lvl', 'o.fl', 'o.per', 'o.tot'].map((x) => h('th', { scope: 'col' }, t(x))))),
            h('tbody', {}, o.rows.map((/** @type {any} */ r) => h('tr', {}, h('th', { scope: 'row' }, rowLabel(r)), h('td', {}, r.floors), h('td', {}, fmt(r.per)), h('td', {}, fmt(r.total))))),
            h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', colspan: 3 }, t('o.sched.tot')), h('td', {}, fmt(total))),
              ...o.basementRows.map((/** @type {any} */ r) => h('tr', { class: 'muted' }, h('th', { scope: 'row', colspan: 2 }, `${rowLabel(r)} (${t('o.sched.bsm')})`), h('td', {}, fmt(Math.round(r.areaEach))), h('td', {}, fmt(Math.round(r.total)))))))),
        o.notes.length ? fold('notes', t('o.notes'), h('ul', {}, o.notes.map((/** @type {any} */ n) => h('li', {}, noteText(n))))) : '');
    }
    KEYS.forEach((k) => {
      const x = c.opts[k], e = cardEls[k];
      e.input.checked = st.opt === k;
      e.input.disabled = !x; e.input.closest('label').classList.toggle('off', !x); // a missing option stays visible, greyed, with the reason
      if (!x) { e.body.replaceChildren(h('div', { class: 'cardhead' }, h('b', {}, t('pp.name.' + k))), h('p', { class: 'hint' }, c.missing?.[k] ? engineText(c.missing[k]) : t('o.c.none'))); return; }
      const [l, v, u] = mainCount(x, type);
      e.body.replaceChildren(
        h('div', { class: 'cardhead' }, h('span', { class: 'sw', style: 'background:' + x.color }), h('b', {}, t('pp.name.' + k)), chip(t('o.checks', { a: x.pass, b: x.total }), x.pass === x.total ? 'pass' : 'fail')),
        k === c.best ? h('p', { class: 'hint' }, t('pp.best')) : '',
        h('div', { class: 'kpis3' }, kpi(l, v, u), kpi(t('k.open'), fmt(x.open), '%'), kpi(t('k.height'), fmt(x.height), 'm')));
    });
  };
}
