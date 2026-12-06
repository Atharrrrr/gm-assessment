// @ts-check
// FEAT-01: translation. English is bundled; Thai loads only when it is needed (own chunk, outside first paint).
// t(key, vars) fills {name} placeholders. A key with the suffix ".1" is used when vars.n is 1.
import en from './lang/en.js';

/** @type {Record<string, Record<string, string>>} */
const dict = { en };
let lang = 'en';
/** @type {Array<() => void>} */ const subs = [];

/** @param {string} l */
async function ensure(l) { if (!dict[l]) dict[l] = (await import('./lang/th.js')).default; }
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
