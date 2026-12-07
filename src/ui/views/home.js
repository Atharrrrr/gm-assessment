// @ts-check
// FEAT-21: the home page. A hero picture of the DINA flow, two actions, and an optional demo-only name and email form.
// The name and email stay in this browser (localStorage key `dina.demoUser`). They are never sent anywhere.
import { h, s } from '../dom.js';
import { t, onLang } from '../i18n.js';

const KEY = 'dina.demoUser';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** @typedef {{ name: string, email: string, savedAt: string }} DemoUser */
/** @typedef {Pick<Storage, 'getItem'|'setItem'|'removeItem'>} Store */
const ls = () => /** @type {Store|null} */ (globalThis.localStorage ?? null);

/** Check the two fields. Returns the text key of each error (a missing key means the field is fine).
 * @param {string} name @param {string} email @returns {{ name?: string, email?: string }} */
export function validate(name, email) {
  /** @type {{ name?: string, email?: string }} */ const e = {};
  if (!name.trim() || name.trim().length > 80) e.name = 'home.name.err';
  const m = email.trim();
  if (m.length > 254 || !EMAIL.test(m)) e.email = 'home.email.err';
  return e;
}

/** The saved demo user, or null. @param {Store|null} [st] */
export function demoUser(st = ls()) {
  try {
    const u = JSON.parse(st?.getItem(KEY) ?? 'null');
    return u && typeof u.name === 'string' && typeof u.email === 'string' ? /** @type {DemoUser} */ (u) : null;
  } catch { return null; }
}
/** Save the demo user in this browser only. Returns the user, or null when a field is wrong or storage is blocked.
 * @param {string} name @param {string} email @param {Store|null} [st] */
export function saveDemoUser(name, email, st = ls()) {
  if (Object.keys(validate(name, email)).length) return null;
  const u = { name: name.trim(), email: email.trim(), savedAt: new Date().toISOString() };
  try { st?.setItem(KEY, JSON.stringify(u)); } catch { return null; }
  return u;
}
/** Remove the saved demo user. @param {Store|null} [st] */
export function forgetDemoUser(st = ls()) { try { st?.removeItem(KEY); } catch { /* storage blocked */ } }

const FLOW = 5, CELL = 150;
/** The hero picture: five small scenes joined by arrows. Colours come from the theme tokens. */
function hero() {
  const cell = (/** @type {number} */ i, /** @type {any[]} */ kids) => s('g', { transform: `translate(${i * CELL + 10} 14)` }, s('rect', { class: 'hc-card', width: 120, height: 120, rx: 14 }), kids);
  const plot = 'M24 40 L96 34 L100 82 L22 86 Z', road = s('path', { class: 'hc-road', d: 'M14 98 H106' });
  const face = (/** @type {string} */ d, /** @type {number} */ o) => s('path', { d, class: 'hc-env', style: `opacity:${o}` });
  const cells = [
    cell(0, [s('path', { d: plot, class: 'hc-plot' }), road]),
    cell(1, [s('path', { d: plot, class: 'hc-plot' }), s('path', { d: 'M36 48 L86 44 L89 72 L34 76 Z', class: 'hc-set' }), road, s('path', { d: 'M26 18 H70 M26 26 H54', class: 'hc-line' })]),
    cell(2, [face('M60 22 L96 42 L60 62 L24 42 Z', 0.55), face('M24 42 L60 62 V100 L24 80 Z', 0.3), face('M96 42 L60 62 V100 L96 80 Z', 0.42)]),
    cell(3, [s('rect', { x: 28, y: 22, width: 64, height: 76, rx: 3, class: 'hc-set' }), s('rect', { x: 42, y: 34, width: 36, height: 64, rx: 2, class: 'hc-a' }), s('path', { d: 'M51 64 l7 7 l12 -14', class: 'hc-arrow', style: 'stroke:#fff;stroke-width:4' })]),
    cell(4, [s('rect', { x: 20, y: 34, width: 48, height: 52, rx: 3, class: 'hc-plan' }), s('path', { d: 'M20 56 H68 M44 34 V86', class: 'hc-line' }),
      s('path', { d: 'M82 50 L98 58 L82 66 L66 58 Z', class: 'hc-env', style: 'opacity:.55' }), s('path', { d: 'M66 58 L82 66 V96 L66 88 Z M98 58 L82 66 V96 L98 88 Z', class: 'hc-env', style: 'opacity:.35' })]),
  ];
  const arrows = Array.from({ length: FLOW - 1 }, (_, i) => s('path', { class: 'hc-arrow', d: `M${i * CELL + 134} 74 H${i * CELL + 152} m-6 -5 l6 5 l-6 5` }));
  return s('svg', { class: 'hero-svg', viewBox: `0 0 ${FLOW * CELL - 10} 148`, role: 'img', 'aria-label': t('home.flow.aria') }, cells, arrows);
}

/** FEAT-38: the link to the project documents, which the host serves at /docs/. @param {string} cls */
export const docsLink = (cls) => h('a', { class: cls, href: '/docs/', target: '_blank', rel: 'noopener' }, h('b', {}, t('docs.t')), h('span', {}, t('docs.d')));

/** Show the home page in `container`. Returns a cleanup function.
 * @param {HTMLElement} container @param {{ onSample(): void, onStart(): void }} opts */
export function mountHome(container, opts) {
  let alive = true;
  /** @param {string} id @param {string} labelKey @param {string} type @param {string} auto @param {string} value */
  const field = (id, labelKey, type, auto, value) => {
    const err = h('span', { class: 'f-err', id: id + '-err', hidden: true });
    const input = h('input', { id, name: id, type, autocomplete: auto, required: true, maxlength: 254, value, 'aria-describedby': id + '-err', oninput: () => show(input, err, null) });
    return { err, input, row: h('div', { class: 'f-row' }, h('label', { for: id }, t(labelKey)), input, err) };
  };
  /** @param {HTMLInputElement} input @param {HTMLElement} err @param {string|null|undefined} key */
  function show(input, err, key) { err.hidden = !key; err.textContent = key ? t(key) : ''; if (key) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }

  function render() {
    const saved = demoUser();
    const status = h('p', { class: 'f-status', role: 'status' });
    const n = field('home-name', 'home.name', 'text', 'name', saved?.name ?? ''), m = field('home-email', 'home.email', 'email', 'email', saved?.email ?? '');
    const savedRow = h('div', { class: 'f-saved' });
    const showSaved = (/** @type {DemoUser|null} */ u) => {
      savedRow.hidden = !u;
      savedRow.replaceChildren(...(u ? [h('span', {}, t('home.saved', { name: u.name })), h('button', { type: 'button', class: 'btn sm', onclick: () => { forgetDemoUser(); n.input.value = m.input.value = ''; showSaved(null); status.textContent = t('home.forgot'); } }, t('home.forget'))] : []));
    };
    showSaved(saved);
    const form = h('form', { class: 'home-form', novalidate: true, 'aria-labelledby': 'home-form-t', onsubmit: (/** @type {Event} */ e) => {
      e.preventDefault();
      const bad = validate(n.input.value, m.input.value);
      show(n.input, n.err, bad.name); show(m.input, m.err, bad.email);
      if (bad.name || bad.email) { (bad.name ? n.input : m.input).focus(); return; }
      const u = saveDemoUser(n.input.value, m.input.value);
      status.textContent = ''; showSaved(u);
    } },
      h('h2', { id: 'home-form-t', class: 'f-title' }, t('home.form.title')), n.row, m.row,
      h('button', { type: 'submit', class: 'btn' }, t('home.save')), savedRow, status, h('p', { class: 'hint' }, t('home.demo')));
    const act = (/** @type {string} */ k, /** @type {() => void} */ fn, /** @type {boolean} */ primary) =>
      h('button', { type: 'button', class: 'btn lg' + (primary ? ' primary' : ''), onclick: fn }, h('b', {}, t(k)), h('small', {}, t(k + '.d')));
    const logo = h('img', { class: 'home-logo', src: new URL('../assets/dina-logo@2x.png', import.meta.url).href, alt: 'DINA ดินา' });
    container.replaceChildren(h('div', { class: 'home', role: 'region', 'aria-label': t('home.aria') }, h('div', { class: 'home-in' },
      h('header', { class: 'home-top' }, h('span', { class: 'plate' }, logo)),
      h('section', { class: 'home-hero' }, h('p', { class: 'eyebrow' }, t('home.eyebrow')), h('h1', { tabindex: -1 }, t('home.title')), h('p', { class: 'lead' }, t('home.sub')),
        h('div', { class: 'home-act' }, act('home.sample', opts.onSample, true), act('home.start', opts.onStart, false)),
        hero(), h('ol', { class: 'flow' }, [1, 2, 3, 4, 5].map((i) => h('li', {}, h('b', {}, t(`home.flow.${i}.t`)), h('span', {}, t(`home.flow.${i}.d`)))))),
      h('section', { class: 'home-side' }, docsLink('home-docs'), form, h('p', { class: 'hint' }, t('home.note'))))));
  }
  render();
  onLang(() => { if (alive && container.isConnected) render(); }); // no way to unsubscribe: the flag stops stale calls
  return () => { alive = false; container.replaceChildren(); };
}
