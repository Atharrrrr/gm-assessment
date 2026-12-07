// @ts-check
// FEAT-01: translation. English is bundled; Thai loads only when it is needed (own chunk, outside first paint).
// t(key, vars) fills {name} placeholders. A key with the suffix ".1" is used when vars.n is 1.
import en from './lang/en.js';
// Per-feature texts live in lang/feat/ so parallel agents never edit the same file; Thai stays lazy.
import f20en from './lang/feat/f20.en.js';
import f16en from './lang/feat/f16.en.js';
import f17en from './lang/feat/f17.en.js';
import f21en from './lang/feat/f21.en.js';
import f23en from './lang/feat/f23.en.js';
import f24en from './lang/feat/f24.en.js';
import f28en from './lang/feat/f28.en.js';
import f29en from './lang/feat/f29.en.js';
import f30en from './lang/feat/f30.en.js';
import f34en from './lang/feat/f34.en.js';

/** @type {Record<string, Record<string, string>>} */
const dict = { en: { ...en, ...f20en, ...f16en, ...f17en, ...f21en, ...f23en, ...f24en, ...f28en, ...f29en, ...f30en, ...f34en } };
let lang = 'en';
/** @type {Array<() => void>} */ const subs = [];

/** @param {string} l */
async function ensure(l) {
  if (dict[l]) return;
  const [th, ...fs] = await Promise.all([import('./lang/th.js'), ...['20', '16', '17', '21', '23', '24', '28', '29', '30', '34'].map((n) => import(`./lang/feat/f${n}.th.js`))]);
  dict[l] = Object.assign({}, th.default, ...fs.map((m) => m.default));
}
const stored = () => { try { return localStorage.getItem('dina.lang') === 'th' ? 'th' : 'en'; } catch { return 'en'; } };

/** Load the saved language. Call once before the first render. */
export async function initLang() { const l = stored(); await ensure(l); lang = l; document.documentElement.lang = l; }
export const getLang = () => lang;
export const locale = () => (lang === 'th' ? 'th-TH' : 'en-US'); // th-TH keeps Arabic digits
export const has = (/** @type {string} */ k) => k in dict[lang];
/** The Thai text of a key, when Thai is loaded (the English view shows the Thai official term too). */
export const thText = (/** @type {string} */ k) => dict.th?.[k];

/** @param {string} k @param {Record<string, string|number>} [v] */
export function t(k, v) {
  const d = dict[lang];
  const s = v && v.n === 1 && (k + '.1') in d ? d[k + '.1'] : d[k] ?? dict.en[k];
  if (s == null) return k;
  return v ? s.replace(/\{(\w+)\}/g, (m, x) => (x in v ? String(v[x]) : m)) : s;
}
export const onLang = (/** @type {() => void} */ f) => { subs.push(f); };
/** @param {string} l */
export async function setLang(l) {
  if ((l !== 'en' && l !== 'th') || l === lang) return;
  await ensure(l);
  lang = l; document.documentElement.lang = l;
  try { localStorage.setItem('dina.lang', l); } catch { /* storage blocked */ }
  subs.forEach((f) => f());
}
