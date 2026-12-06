// @ts-check
// FEAT-22: the sample tour. It loads the demo plot and walks 6 stops on the real app, with a small card (Back, Next, Exit).
import { h, announce } from './dom.js';
import { t, onLang } from './i18n.js';
import { initial } from '../state/store.js';

/** The sample plot: 60 x 40 m (2,400 m²) next to Sukhumvit Road, side 1 on the road. It is the plot the road snap gives at the
 *  demo centre; the plain demo square sits on the road itself, which satellite images show. Illustrative only: not a real land parcel. */
export const TOUR_PLOT = /** @type {import('../engine/types').LngLat[]} */ ([[100.5850115, 13.7200417], [100.5854598, 13.7197223], [100.5856776, 13.7200145], [100.5852293, 13.7203339]]);

/** Each stop sets the step and view through the store, like the app's own step change. */
export const STOPS = [
  { step: 2, view: 'map' }, // the site on the map
  { step: 3, view: 'map' }, // the zoning rules
  { step: 3, view: '3d' }, // the building envelope
  { step: 5, view: '3d' }, // designs A, B and C
  { step: 5, view: 'plan' }, // floor plans
  { step: 6, view: '3d' }, // a design in 3D
];

/** @type {null|(() => void)} */ let close = null;
/** Close the tour card. The sample stays loaded. */
export function exitTour() { close?.(); }

/** Load the sample site and start the tour. @param {{ store: ReturnType<typeof import('../state/store.js').createStore> }} ctx */
export function startTour(ctx) {
  exitTour();
  const S = ctx.store, d = initial(), opener = /** @type {HTMLElement|null} */ (document.activeElement);
  S.set({ plot: TOUR_PLOT, roadEdge: 0, roadEdge2: -1, roadConfirmed: true, zone: 'auto', intent: d.intent, opt: 'A', floor: null, tool: '', draft: [], plotError: '', site: true, maxStep: 6 });
  S.clearHistory();
  let i = 0, ended = false;
  const title = h('h2', { id: 'tour-t', tabindex: -1 }), text = h('p', { id: 'tour-d' }), count = h('span', { class: 'tour-n' }), dots = h('span', { class: 'tour-dots', 'aria-hidden': 'true' });
  const back = h('button', { type: 'button', class: 'btn sm', onclick: () => go(i - 1) }), next = h('button', { type: 'button', class: 'btn sm primary', onclick: () => (i === STOPS.length - 1 ? end() : go(i + 1)) });
  const exit = h('button', { type: 'button', class: 'btn sm ghost', onclick: () => end() });
  const card = h('section', { class: 'tour', role: 'group', 'aria-labelledby': 'tour-t', 'aria-describedby': 'tour-d' }, h('div', { class: 'tour-head' }, count, dots, exit), title, text, h('div', { class: 'tour-foot' }, back, next));
  function fill() {
    const k = i + 1;
    title.textContent = t(`tour.${k}.t`); text.textContent = t(`tour.${k}.d`);
    count.textContent = t('tour.n', { n: k, total: STOPS.length });
    dots.replaceChildren(...STOPS.map((_, j) => h('i', { class: j === i ? 'on' : j < i ? 'done' : '' })));
    back.textContent = t('tour.back'); back.disabled = i === 0; next.textContent = t(i === STOPS.length - 1 ? 'tour.done' : 'tour.next'); exit.textContent = t('tour.exit');
    card.setAttribute('aria-label', t('tour.label'));
  }
  /** @param {number} n */
  function go(n) {
    if (n < 0 || n >= STOPS.length) return;
    i = n; const { step, view } = STOPS[n];
    S.set({ step, view, maxStep: 6, draft: [], plotError: '' });
    fill(); announce(`${count.textContent}. ${title.textContent}. ${text.textContent}`);
    title.focus({ preventScroll: true });
  }
  /** Esc exits, unless a dialog is open (the dialog takes Esc first). @param {KeyboardEvent} e */
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) end(); };
  function end() {
    if (ended) return; ended = true; close = null;
    document.removeEventListener('keydown', onKey); card.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }
  close = end;
  onLang(() => { if (!ended) fill(); });
  document.addEventListener('keydown', onKey);
  document.body.append(card);
  go(0);
}
