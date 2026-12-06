// @ts-check
// FEAT-08 / FEAT-17 (designs A, B and C on screen): step 5. Up to three options on one site model, with floor table, checks and notes from the engine.
import * as facade from './facade.js'; // FEAT-30
import { h, icon, chip, fmt } from '../dom.js';
import { t } from '../i18n.js';
import { checkLabel, noteText, rowLabel, engineText } from '../checks.js';
import { checkText } from '../../state/viewmodel.js';
import { stepsBack } from '../format.js';

/** The FAR limit from the rule table (zone ย.10 says 8). @param {any} c */
const farLimit = (c) => Number(c.rules.find((/** @type {any} */ r) => r.id === 'R-FAR')?.value) || 8;
const kpi = (/** @type {string} */ l, /** @type {string} */ v, /** @type {string=} */ u) => h('div', { class: 'kpi' }, h('span', { class: 'lbl' }, l), h('b', {}, v, u ? h('small', {}, ' ' + u) : null));
/** One check line: pass, fail or info. Text comes from the engine check (`raw`) so it follows the language. @param {{ label: string, text: string, pass: boolean, info: boolean, raw?: any }} k */
export const checkItem = (k) => (k.raw && (k = { ...k, label: checkLabel(k.raw), text: checkText(k.raw) }), h('li', { class: k.info ? 'info' : k.pass ? 'ok' : 'bad' }, h('span', { class: 'ck' }, icon(k.info ? 'info' : k.pass ? 'check' : 'x', 16)),
  h('div', {}, h('b', {}, k.label), k.text ? h('small', {}, k.text) : null), k.info ? chip(t('chip.info'), 'info') : chip(t(k.pass ? 'chip.pass' : 'chip.fail'), k.pass ? 'pass' : 'fail')));

const KEYS = ['A', 'B', 'C'];

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, { store }) {
  const cards = h('div', { class: 'cards', role: 'radiogroup', 'aria-label': t('o.pick') }), detail = h('div', { class: 'detail' }), cardEls = /** @type {Record<string, any>} */ ({});
  KEYS.forEach((k) => {
    const body = h('div');
    cardEls[k] = { body, input: h('input', { type: 'radio', name: 'opt', value: k, onchange: () => store.set({ opt: k, floor: null }) }) };
    cards.append(h('label', { class: 'card opt opt-' + k }, cardEls[k].input, body));
  });
  const nofit = h('p', { class: 'inline-warn', role: 'status' }, icon('alert', 16), ' ', t('err.nofit'));
  nofit.hidden = true;
  const look = h('div', { class: 'facade-box' });
  el.append(h('div', { class: 'row between' }, h('h3', { class: 'sub' }, t('o.results')), chip(t('chip.concept'), 'info')), nofit, cards, detail, look);
  const updLook = facade.mount(look, /** @type {any} */ ({ store }));
  return (/** @type {import('../../state/store.js').State} */ st, /** @type {any} */ c) => {
    look.hidden = !c?.opts?.[st.opt]; if (!look.hidden) updLook(st);
    if (!c) { detail.textContent = t('r.nodraw'); cards.hidden = true; return; }
    cards.hidden = false;
    nofit.hidden = !!(c.opts.A || c.opts.B); // no design fits: say what to change (the reasons are on the cards)
    KEYS.forEach((k) => {
      const o = c.opts[k], e = cardEls[k];
      e.input.checked = st.opt === k;
      e.input.disabled = !o; e.input.closest('label').classList.toggle('off', !o); // a missing option stays visible, greyed, with the reason
      if (!o) { e.body.replaceChildren(h('div', { class: 'cardhead' }, h('b', {}, k === 'C' ? t('o.name', { k, name: t('opt.C.name') }) : t('cmp.opt', { k }))), h('p', { class: 'hint' }, c.missing?.[k] ? engineText(c.missing[k]) : t('o.c.none'))); return; }
      const all = o.pass === o.total;
      e.body.replaceChildren(
        h('div', { class: 'cardhead' }, h('span', { class: 'sw', style: 'background:' + o.color }), h('b', {}, t('o.name', { k, name: t(`opt.${k}.name`) })), c.zone?.useChecked === false ? chip(t('f23.chip.part', { a: o.pass, b: o.total }), 'assumed') : chip(t('o.checks', { a: o.pass, b: o.total }), all ? 'pass' : 'fail')),
        h('p', { class: 'hint' }, t('o.blurb.' + k) + (k === 'A' && stepsBack(o.rows) ? ' ' + t('o.blurb.A.step') : '')),
        h('div', { class: 'kpis3' }, kpi(t('k.gfa'), fmt(o.GFA), 'm²'), kpi(t('k.open'), fmt(o.open), '%'), kpi(t('k.height'), fmt(o.height), 'm')));
    });
    const o = c.opts[st.opt];
    if (!o) { detail.replaceChildren(h('h3', { class: 'sub' }, t('o.detail', { k: st.opt })), h('p', { class: 'inline-warn' }, icon('alert', 16), ' ', c.missing?.[st.opt] ? engineText(c.missing[st.opt]) : t('o.c.none'))); return; }
    const total = o.rows.reduce((/** @type {number} */ a, /** @type {any} */ r) => a + r.total, 0);
    detail.replaceChildren(
      h('h3', { class: 'sub' }, t('o.detail', { k: o.key })),
      c.env.blocked ? h('p', { class: 'inline-warn' }, icon('alert', 16), ' ', engineText(c.env.blocked)) : '', // replaceChildren prints null as text
      h('dl', { class: 'dl' },
        ...[[t('k.gfa.full'), `${fmt(o.GFA)} m²`, t('k.gfa.t')], [t('k.far'), t('k.far.v', { a: fmt(o.FAR, 2), b: fmt(farLimit(c), 2) }), t('k.far.t')],
          [t('k.floors'), `${fmt(o.floors)} / ${fmt(o.height)} m`, ''], [t(`unit.n.${st.intent.type}`), fmt(o.units), t('o.avg', { a: fmt(o.avgUnit) })],
          [t('k.park'), t('o.park.v', { a: fmt(o.parkProv), b: fmt(o.parkReq) }), ''], [t('k.open2'), t('o.open.v', { a: fmt(o.open, 1), b: fmt(o.openReq, 1) }), '']]
          .flatMap(([a, b, x]) => [h('dt', {}, a), h('dd', { class: 'mono' }, b, x ? h('small', {}, x) : null)])),
      h('div', { class: 'row between' }, h('h3', { class: 'sub' }, t('o.checks.t', { k: o.key })), chip(t('chip.concept'), 'info')),
      h('ul', { class: 'checklist' }, o.checks.map(checkItem)),
      o.notes.length ? h('details', { class: 'more' }, h('summary', {}, t('o.notes')), h('ul', {}, o.notes.map((/** @type {any} */ n) => h('li', {}, noteText(n))))) : '',
      h('details', { class: 'more' }, h('summary', {}, t('o.sched')),
        h('table', { class: 'sched' }, h('caption', { class: 'sr' }, t('o.sched.cap')),
          h('thead', {}, h('tr', {}, ['o.lvl', 'o.fl', 'o.per', 'o.tot'].map((x) => h('th', { scope: 'col' }, t(x))))),
          h('tbody', {}, o.rows.map((/** @type {any} */ r) => h('tr', {}, h('th', { scope: 'row' }, rowLabel(r)), h('td', {}, r.floors), h('td', {}, fmt(r.per)), h('td', {}, fmt(r.total))))),
          h('tfoot', {}, h('tr', {}, h('th', { scope: 'row', colspan: 3 }, t('o.sched.tot')), h('td', {}, fmt(total))),
            ...o.basementRows.map((/** @type {any} */ r) => h('tr', { class: 'muted' }, h('th', { scope: 'row', colspan: 2 }, `${rowLabel(r)} (${t('o.sched.bsm')})`), h('td', {}, fmt(Math.round(r.areaEach))), h('td', {}, fmt(Math.round(r.total)))))))),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => store.set({ view: st.view === 'plan' ? '3d' : 'plan' }) }, t(st.view === 'plan' ? 'o.show3d' : 'o.showplan'))));
  };
}
