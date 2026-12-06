// @ts-check
// FEAT-04 (display toggles) / FEAT-05 (rules): step 3. Show the rules before any result. Each switch changes the envelope in 3D.
import { h, icon, chip, tagChip, fmt } from '../dom.js';
import { t, getLang, has } from '../i18n.js';
import { engineText, useRuleText } from '../checks.js';
import { ruleValue, isShortValue } from '../format.js';
import { zone } from '../zone.js';
import { toInputs, ZONES, PREVIEW_ZONES } from '../../state/store.js';
import { zoneDef } from '../../engine/rules/zones.js'; // FEAT-23
import { params as P } from '../../engine/rules/bkk-2556-y10.js';
import { zoneParts } from './discover.js';

const TOGGLES = /** @type {const} */ (['setbacks', 'roadPlane', 'highrise', 'far']);

/** Thai text of one rule field when it exists, else the engine text. @param {import('../../engine/types').RuleRow} r @param {'n'|'v'|'u'|'note'|'a'} f @param {string} en */
let curZone = 'ย.10'; // FEAT-23: the curated Thai use-rule texts describe ย.10 only; other zones use the engine text, translated
const field = (r, f, en) => (getLang() !== 'th' ? en
  : /^R-USE-/.test(r.id) && curZone !== 'ย.10' && (f === 'v' || f === 'note') ? useRuleText(en)
    : has(`rule.${r.id}.${f}`) ? t(`rule.${r.id}.${f}`, { ...P, gfaXl: fmt(P.gfaXl) }) : en);

/** @param {import('../../engine/types').RuleRow} r */
export function ruleView(r) {
  const th = getLang() === 'th', code = /\((L-\d)\)/.exec(r.instrument)?.[1] ?? r.instrument;
  const instr = th && has('rule.i.' + code) ? t('rule.i.' + code) + (/\(L-\d\)/.test(r.instrument) ? ` (${code})` : '') : r.instrument;
  const article = th ? field(r, 'a', r.article.replace(/\bpara\b/, t('r.para'))) : r.article;
  return { name: field(r, 'n', th && r.nameTh ? r.nameTh : r.nameEn), value: field(r, 'v', String(r.value)), unit: field(r, 'u', r.unit), note: field(r, 'note', r.note ?? ''), instr, article };
}

/** @param {import('../../engine/types').RuleRow} r */
function ruleCard(r) {
  const x = ruleView(r), short = isShortValue({ value: x.value }), th = getLang() === 'en' && r.nameTh ? h('span', { class: 'th-name', lang: 'th' }, r.nameTh) : null; // English mode shows the Thai official term too
  return h('details', { class: 'rule' },
    h('summary', {}, h('span', { class: 'rule-main' }, h('b', {}, x.name), th),
      short ? h('span', { class: 'rule-val' }, h('b', {}, ruleValue({ value: x.value, unit: x.unit }))) : null),
    short ? null : h('p', { class: 'rule-why' }, ruleValue({ value: x.value, unit: x.unit })),
    x.note ? h('p', { class: 'rule-why' }, x.note) : null,
    h('div', { class: 'rule-foot' }, tagChip(r.tag), h('small', {}, t('r.src2', { i: x.instr, a: x.article }))));
}

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, { store }) {
  const effect = h('div', { class: 'effect' }), callout = h('div', { class: 'note warn', role: 'status' }), zoneBox = h('p', { class: 'hint', role: 'status' });
  // FEAT-17: zone picker. 'auto' follows the city map; the other three are the supported zones.
  const zoneCode = h('span', { class: 'zone-code' }), zoneName = h('b'), zoneFar = h('p', { class: 'hint' });
  // FEAT-23: a list scales to every zone. Fully checked zones first, then the partly checked ones.
  const zName = (/** @type {string} */ code) => { const d = zoneDef(code); return d ? (getLang() === 'th' ? d.nameTh : d.nameEn) : ''; };
  const opt = (/** @type {string} */ v) => h('option', { value: v }, `${v} – ${zName(v)} (FAR ${zoneDef(v)?.far})`);
  const pick = /** @type {HTMLSelectElement} */ (h('select', { id: 'zone-pick', onchange: (/** @type {any} */ e) => store.set({ zone: e.target.value }) },
    h('option', { value: 'auto' }, t('z.auto')), h('optgroup', { label: t('f23.zone.full') }, ZONES.map(opt)), h('optgroup', { label: t('f23.zone.part') }, PREVIEW_ZONES.map(opt))));
  const previewNote = h('p', { class: 'note warn', role: 'status' }, icon('alert', 16), ' ', t('f23.zone.preview'));
  const hrNote = h('small', { class: 'toggle-note' }, t('r.noeffect')), list = h('div', { class: 'rules' }), rest = h('div', { class: 'rules' });
  const sw = TOGGLES.map((k) => {
    const inp = h('input', { type: 'checkbox', role: 'switch', id: 'tg-' + k, onchange: (/** @type {any} */ e) => store.set({ env: { ...store.get().env, [k]: e.target.checked } }) });
    return h('label', { class: 'toggle', for: 'tg-' + k }, h('span', { class: 'toggle-tx' }, h('b', {}, t('r.tg.' + k)), h('small', {}, t('r.tg.' + k + '.t')), k === 'highrise' ? hrNote : null), inp, h('span', { class: 'switch', 'aria-hidden': 'true' }));
  });
  el.append(
    h('div', { class: 'card zone-card' }, h('div', { class: 'row' }, h('span', { class: 'lbl' }, t('r.zone'))),
      h('div', { class: 'zone-line' }, zoneCode, h('div', {}, zoneName, h('p', { class: 'hint' }, t('zone.plan')))), zoneFar, zoneBox,
      h('div', { class: 'field zone-pick' }, h('label', { class: 'lbl', for: 'zone-pick' }, t('z.pick')), pick), previewNote),
    callout,
    h('section', { class: 'card' }, h('h3', { class: 'card-t' }, t('r.try')), h('p', { class: 'hint' }, t('r.try.t')), h('div', { class: 'toggles' }, sw), effect),
    h('h3', { class: 'sub' }, t('r.list')), list, h('details', { class: 'more' }, h('summary', {}, t('r.na')), rest),
    h('p', { class: 'hint' }, t('r.legend')));
  let rulesKey = '';
  return (/** @type {import('../../state/store.js').State} */ st, /** @type {any} */ c) => {
    const zc = /** @type {string} */ (/** @type {any} */ (toInputs(st)).zone), zd = zoneDef(zc), zr = c?.zone ?? { code: zd?.code ?? zc, far: zd?.far ?? null, osrPctGfa: zd?.osrPctGfa ?? null }; // no result yet (or refused): the zone's own values, never ย.10's
    zoneCode.textContent = zr.code; zoneName.textContent = zName(zr.code); zoneFar.hidden = zr.far == null || zr.osrPctGfa == null;
    if (!zoneFar.hidden) zoneFar.textContent = t('z.far', { far: fmt(zr.far), osr: fmt(zr.osrPctGfa, Number.isInteger(zr.osrPctGfa) ? 0 : 1) });
    if (document.activeElement !== pick) pick.value = st.zone; previewNote.hidden = c?.zone?.useChecked !== false;
    TOGGLES.forEach((k) => { /** @type {HTMLInputElement} */ (el.querySelector('#tg-' + k)).checked = st.env[k]; });
    callout.hidden = st.roadWidth >= 10; hrNote.hidden = st.roadWidth < 10; // the high-rise rule only bites on a narrow road
    const lowKey = st.roadWidth + getLang();
    if (callout.dataset.k !== lowKey) callout.dataset.k = lowKey, callout.replaceChildren(icon('alert', 18), h('div', {}, h('b', {}, t('r.low')), ' ', t('r.low.t', { w: fmt(st.roadWidth, 1) }), ' ', chip(t('chip.asm'), 'assumed')));
    const zk = zone.status === 'idle' ? '' : zoneParts().join(' ') + zone.status + getLang();
    if (zoneBox.dataset.k !== zk) zoneBox.dataset.k = zk, zoneBox.replaceChildren(...(zone.status === 'idle' ? [] : [...zoneParts(), ' ', zone.status === 'ok' ? chip(t('chip.official'), 'ver') : '']));
    effect.replaceChildren(...(c ? (c.env.blocked ? [h('p', { class: 'inline-warn' }, icon('alert', 16), ' ', engineText(c.env.blocked))]
      : [h('div', {}, h('span', { class: 'lbl' }, t('r.env.h')), isFinite(c.env.hLaw) ? h('b', { class: 'kpi-num sm' }, fmt(c.env.hLaw), h('small', {}, ' m')) : h('b', { class: 'kpi-num sm' }, t('r.env.none'))),
        h('div', {}, h('span', { class: 'lbl' }, t('r.env.a')), h('b', { class: 'kpi-num sm' }, fmt(c.env.area), h('small', {}, ' m²'))),
        c.env.cap == null ? h('p', { class: 'hint' }, t('iso.env.note')) : '', c.env.farZ != null ? h('p', { class: 'hint' }, t('r.far.t', { h: fmt(c.env.farZ) })) : '']) : [t('r.nodraw')]));
    const k = (c ? c.ruleSetVersion + c.rules.map((/** @type {any} */ r) => r.id + (r.applies ? 1 : 0)).join() + (c.zone?.code ?? '') : '') + getLang(); // the rule list changes with the plot, the zone, the language and the rule set
    if (c && k !== rulesKey) {
      rulesKey = k; curZone = c.zone?.code ?? 'ย.10';
      list.replaceChildren(...c.rules.filter((/** @type {any} */ r) => r.applies).map(ruleCard));
      rest.replaceChildren(...c.rules.filter((/** @type {any} */ r) => !r.applies).map(ruleCard));
    }
  };
}
