// @ts-check
// FEAT-30: the "Building look" panel. Material, wall colour and window share for the selected design. Looks only: no area or check reads it.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { MATERIALS, PALETTE, DESIGN_HEX, WINDOW_MIN, WINDOW_MAX, resolveFacade, mergeFacade, PRESETS } from '../../scene/mesh.js';

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, { store }) {
  /** @param {any} patch null resets the selected design */
  const change = (patch) => { const st = /** @type {any} */ (store.get()); store.set(/** @type {any} */ ({ facade: mergeFacade(st.facade, st.opt, patch) })); };
  /** A group of swatch radio buttons (arrow keys move inside the group, like any radio group). */
  const radios = (/** @type {string} */ name, /** @type {string[]} */ vals, /** @type {(v: string) => any} */ label, /** @type {(b: HTMLElement, v: string) => void} */ paint, /** @type {(v: string) => void} */ pick) =>
    vals.map((v) => {
      const input = h('input', { type: 'radio', name, value: v, onchange: () => pick(v) }), sw = h('span', { class: 'fx-sw' });
      paint(sw, v);
      return h('label', { class: 'fx-opt' }, input, sw, h('span', { class: 'fx-name' }, label(v)));
    });
  const mats = radios('fx-mat', MATERIALS, (v) => t('fx.m.' + v), (b, v) => { b.dataset.m = v; b.style.setProperty('--win', PRESETS[/** @type {keyof typeof PRESETS} */ (v)].win); }, (v) => change({ material: v }));
  const cols = radios('fx-col', PALETTE, (v) => h('span', { class: 'vh' }, v), (b, v) => b.style.setProperty('background', v), (v) => change({ colour: v }));
  const picker = h('input', { type: 'color', id: 'fx-picker', 'aria-label': t('fx.picker'), onchange: (/** @type {any} */ e) => change({ colour: e.target.value }) });
  const range = h('input', { type: 'range', id: 'fx-win', min: WINDOW_MIN, max: WINDOW_MAX, step: 5, oninput: (/** @type {any} */ e) => { out.textContent = e.target.value + ' %'; change({ windowPct: +e.target.value }); } });
  const out = h('output', { for: 'fx-win' });
  const reset = h('button', { type: 'button', class: 'btn', onclick: () => change(null) }, t('fx.reset'));
  const title = h('h3', { class: 'sub' });
  el.append(title, h('p', { class: 'hint' }, t('fx.note')),
    h('fieldset', { class: 'fx-group' }, h('legend', {}, t('fx.material')), h('div', { class: 'fx-row' }, mats)),
    h('fieldset', { class: 'fx-group' }, h('legend', {}, t('fx.colour')), h('div', { class: 'fx-row' }, cols), h('label', { class: 'fx-pick', for: 'fx-picker' }, t('fx.other'), picker)),
    h('div', { class: 'field' }, h('label', { for: 'fx-win' }, t('fx.windows')), h('div', { class: 'slider' }, range, out)), reset);
  return (/** @type {import('../../state/store.js').State} */ st) => {
    const k = st.opt, f = resolveFacade(/** @type {any} */ (st).facade, k, DESIGN_HEX[k] ?? DESIGN_HEX.A);
    title.textContent = t('fx.title', { k });
    mats.forEach((l) => { l.firstChild.checked = l.firstChild.value === f.material; });
    cols.forEach((l) => { l.firstChild.checked = l.firstChild.value.toLowerCase() === f.colour.toLowerCase(); });
    if (document.activeElement !== picker) picker.value = f.colour;
    if (document.activeElement !== range) range.value = String(f.windowPct);
    out.textContent = f.windowPct + ' %';
    reset.disabled = !(/** @type {any} */ (st).facade?.[k]);
  };
}
