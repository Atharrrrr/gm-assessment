// @ts-check
// FEAT-01: tiny DOM helpers. Text goes in as text nodes only, never as HTML. `esc` is for any rare HTML string.
import { t, locale } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';

/** Escape text for use inside an HTML string. @param {unknown} s */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** Set CSS from "a:b;c:d" through the CSSOM (allowed by the CSP, unlike a style attribute). */
function css(/** @type {HTMLElement|SVGElement} */ e, /** @type {string} */ text) {
  for (const d of text.split(';')) { const i = d.indexOf(':'); if (i > 0) e.style.setProperty(d.slice(0, i).trim(), d.slice(i + 1).trim()); }
}

/** @param {Element} e @param {Record<string, any>|null|undefined} attrs @param {any[]} kids */
function fill(e, attrs, kids) {
  for (const k in attrs || {}) {
    const v = /** @type {any} */ (attrs)[k];
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'text') e.textContent = v;
    else if (k === 'style') css(/** @type {any} */ (e), String(v));
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') /** @type {any} */ (e)[k] = v;
    else e.setAttribute(k, v === true ? (k.startsWith('aria-') ? 'true' : '') : v);
  }
  (function add(/** @type {any[]} */ list) {
    for (const c of list) {
      if (c == null || c === false) continue;
      if (Array.isArray(c)) add(c);
      else e.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  })(kids);
  return e;
}
/** @param {string} tag @param {Record<string, any>|null} [attrs] @param {...any} kids @returns {any} */
export const h = (tag, attrs, ...kids) => fill(document.createElement(tag), attrs, kids);
/** @param {string} tag @param {Record<string, any>|null} [attrs] @param {...any} kids @returns {any} */
export const s = (tag, attrs, ...kids) => fill(document.createElementNS(NS, tag), attrs, kids);

/* Line icons on a 24 x 24 grid ('o:cx,cy,r' draws a circle). Shapes follow the Lucide set (ISC licence). */
/** @type {Record<string, string[]>} */
const ICON = {
  check: ['M5 12.5l4.5 4.5L19 7.5'], x: ['M6 6l12 12M18 6L6 18'], search: ['o:11,11,6.5', 'M20 20l-4.2-4.2'],
  gear: ['M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z', 'o:12,12,3'],
  help: ['o:12,12,9.5', 'M9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.7-2.5 2.2-2.5 3.8M12 17.2v.1'],
  undo: ['M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'], redo: ['M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3'],
  draw: ['M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1zM14 7l3 3'], move: ['M5 4l14 6.5-6 2-2 6L5 4z'],
  trash: ['M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6'], left: ['M15 5l-7 7 7 7'], right: ['M9 5l7 7-7 7'],
  rotl: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'], rotr: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  alert: ['M12 3l10 18H2L12 3zM12 10v5M12 18v.1'], info: ['o:12,12,9.5', 'M12 11v6M12 7.5v.1'], pin: ['M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z', 'o:12,9.5,2.5'],
  condo: ['M5 21V4l9-2v19M14 8h5v13M5 21h15M8.5 7.5h2M8.5 11h2M8.5 14.5h2M17 12h.1M17 16h.1'],
  office: ['M4 21V6l8-3 8 3v15M4 21h16M9 10h2M13 10h2M9 14h2M13 14h2M10.5 21v-3h3v3'],
  hotel: ['M3 18V6M3 14h18v4M21 14v-2.5A2.5 2.5 0 0 0 18.5 9H11v5', 'o:7,11,1.6'],
  retail: ['M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M9.5 20v-5h5v5'], // FEAT-27 (Lucide 'store', ISC)
  mixed: ['M4 21V8l6-3v16M10 9h10v12M4 21h16M13 13h4M13 17h4M6.5 11h1M6.5 15h1'], // FEAT-27
  export: ['M12 15V3M7 8l5-5 5 5M5 14v6h14v-6'], dot: ['o:12,12,2'],
};
/** @param {string} name @param {number} [size] */
export const icon = (name, size = 18) => s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ico' },
  ICON[name].map((d) => (d.startsWith('o:') ? (([x, y, r]) => s('circle', { cx: x, cy: y, r }))(d.slice(2).split(',')) : s('path', { d }))));

/** @type {Record<string, string>} */
const CHIP_ICON = { pass: 'check', fail: 'x', assumed: 'dot', info: 'info', warn: 'alert', ver: 'check', prov: 'dot' };
/** kind: pass fail assumed info warn ver prov. The icon keeps colour from being the only signal. @param {string} label @param {string} kind */
export const chip = (label, kind) => h('span', { class: 'tag tag-' + kind }, icon(CHIP_ICON[kind], 12), label);
/** Rule tag V / I / A / Q as a chip with a full word. @param {string} tag */
export const tagChip = (tag) => ({ V: () => chip(t('chip.ver'), 'ver'), I: () => chip(t('chip.inf'), 'info'), A: () => chip(t('chip.asm'), 'assumed'), Q: () => chip(t('chip.q'), 'warn') }[/** @type {'V'} */ (tag)] ?? (() => chip(tag, 'prov')))();

/** @param {number} x @param {number} [d] */
export const fmt = (x, d = 0) => Number(x).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });

/** Say something to screen readers, after a short pause so it does not cut off other speech. */
export const announce = (() => {
  /** @type {any} */ let timer;
  return (/** @type {string} */ msg) => { clearTimeout(timer); timer = setTimeout(() => { const l = document.getElementById('live'); if (l) l.textContent = msg; }, 400); };
})();
