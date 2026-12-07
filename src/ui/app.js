// @ts-check
// FEAT-01..04: the app shell. Top bar, stepper, panel, canvas (the real map plus the 3D and plan views), dialogs and event wiring.
// Views only read the store. The shell is built again when the language changes. The store keeps all state.
import { ANALYTICS } from '../config.js';
import { h, s, icon, fmt, announce } from './dom.js';
import { engineText, rowLabel } from './checks.js';
import { t, initLang, getLang, setLang, onLang } from './i18n.js';
import { plotMetres, area } from './geom.js';
import { longestSide } from './format.js';
import { toViewModel } from '../state/viewmodel.js';
import { problemOf } from '../state/problem.js';
import { toInputs } from '../state/store.js';
import { installLayers, updateLayers, retheme } from '../scene/layers.js';
import { fitPlot, edgeAt } from '../scene/map.js';
import { createDrawing } from '../scene/draw.js';
import { createLayer3d } from '../scene/layer3d.js';
import { setBuildingsHidden } from '../scene/hide.js'; // FEAT-16a
import { installZoneMap } from '../scene/zonemap.js'; // FEAT-24
import { installBasemapSwitcher } from '../scene/basemap.js'; // FEAT-26
import { zone, checkZone } from './zone.js';
import { render as renderIso } from './render/iso3d.js';
import { render as renderPlan, planRows } from './render/plan2d.js';
import { mountPlanEdit } from './views/planedit.js'; // FEAT-30
import * as discover from './views/discover.js';
import * as site from './views/site.js';
import * as rules from './views/rules.js';
import * as intent from './views/intent.js';
import * as options from './views/options.js';
import * as compare from './views/compare.js';

/** @typedef {{ store: ReturnType<typeof import('../state/store.js').createStore>, map: import('maplibre-gl').Map, vm: () => ReturnType<typeof toViewModel>,
 *   redraw: () => void, startOver: () => void, openReport: () => void, go: (n: number) => void }} Ctx */

const IDS = ['discover', 'site', 'rules', 'intent', 'options', 'compare'];
const VIEWS = [discover, site, rules, intent, options, compare];
const DEFAULT_VIEW = [, 'map', 'map', '3d', '3d', '3d', '3d'];
const viewsFor = (/** @type {number} */ step) => (step === 1 ? ['map'] : step < 5 ? ['map', '3d'] : ['map', '3d', 'plan']);
const wide = () => matchMedia('(min-width:900px)').matches, phone = () => matchMedia('(max-width:599px)').matches;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {{ store: Ctx['store'], map: Ctx['map'], mapEl: HTMLElement, statusEl: HTMLElement, plotFromHash: boolean }} boot
 */
export async function startApp({ store: S, map, mapEl, statusEl, plotFromHash }) {
  await initLang();
  const shell = /** @type {HTMLElement} */ (document.getElementById('shell'));
  let view = /** @type {{ draw(): void, title: HTMLElement, canvas: HTMLElement }|null} */ (null);
  let queued = false, prev = S.get();
  const reasonBlocked = (/** @type {import('../state/store.js').State} */ st, /** @type {number} */ n) => (n >= 2 && !st.site ? t('nav.block.site') : n >= 3 && (st.plot.length < 3 || st.plotError) ? t('nav.block.plot') : n >= 5 && vm()?.stop ? t('nav.block.fit') : '');

  // The view model is cached on the result, the display toggles and the intent, so a redraw that changes none of them is cheap.
  let memoKey = /** @type {any[]} */ ([]), memo = /** @type {ReturnType<typeof toViewModel>} */ (null);
  const vm = () => { const st = S.get(), k = [st.result, st.env, st.intent, st.step === 3]; if (k.some((x, i) => x !== memoKey[i])) { memoKey = k; memo = toViewModel(st.result, st); } return memo; };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; view?.draw(); }); } };
  /** @type {Ctx} */
  const ctx = { store: S, map, vm, redraw: schedule, startOver: () => {}, openReport: () => {}, go: (n) => go(n) };

  /* ---------- map: layers, click handling, drawing tools ---------- */
  const layer3d = createLayer3d(map); /** @type {any} */ (window).__layer3d = layer3d; // FEAT-11; the e2e hook, like __app
  let installed = false, /** @type {any[] | null} */ layerKey = null;
  const install = () => { if (installed || !map.isStyleLoaded()) return; installed = true; installLayers(map); installZoneMap(map); schedule(); };
  { const bm = h('div', { class: 'maplibregl-ctrl bm-ctrl' }); map.addControl({ onAdd: () => bm, onRemove: () => bm.remove() }, 'top-left'); installBasemapSwitcher(map, bm); } // FEAT-26
  map.on('load', install); map.on('styledata', install); install();
  // A style or tile failure is only a message: the plot and the SVG views do not need the map tiles.
  let mapFail = false;
  // Only the base map counts: the style itself, or the vector tiles failing 3 times in a row. One missing tile, glyph or image is ignored.
  let tileErr = 0;
  const baseSrc = (/** @type {any} */ e) => !!e.sourceId && /** @type {any} */ (map.getSource(e.sourceId))?.type === 'vector';
  const styleDown = () => { try { return !map.getStyle()?.layers?.length; } catch { return true; } };
  map.on('error', (/** @type {any} */ e) => {
    if (baseSrc(e)) tileErr++;
    if (!mapFail && ((baseSrc(e) && tileErr >= 3) || (!e.sourceId && !e.tile && styleDown()))) { mapFail = true; schedule(); }
  });
  map.on('data', (/** @type {any} */ e) => { if (e.dataType === 'source' && e.isSourceLoaded && baseSrc(e)) { tileErr = 0; if (mapFail) { mapFail = false; schedule(); } } });
  mapEl.setAttribute('aria-label', t('map.aria'));

  const backToSite = () => { if (S.get().view !== 'map') S.set({ view: 'map' }); fitPlot(map, S.get().plot, reduced()); announce(t('mp.back')); }; // FEAT-37

  let applied = /** @type {''|'draw'|'edit'} */ (''), pushed = /** @type {any} */ (null), chain = Promise.resolve();
  let lastReject = 0;
  const drawing = createDrawing(map, {
    onDragStart: () => S.checkpoint(),
    onReject: () => { const now = Date.now(); if (now - lastReject < 300) return; lastReject = now; S.set({ plotError: t('s.err.bad') }); announce(t('s.err.bad')); }, // one rejected finish can call twice
    onPlot: (ring, how) => {
      pushed = ring;
      if (how === 'draw') {
        const err = site.check(ring);
        if (err) { S.set({ plotError: err }); return; }
        S.checkpoint(); S.set({ plot: ring, plotError: '', roadEdge: longestSide(plotMetres(ring)), roadEdge2: -1, roadConfirmed: false, tool: 'edit' });
        announce(t('s.ann.closed'));
      } else S.set({ plot: ring, plotError: '' });
    },
  });
  /** Start, stop or refresh the map tool so it matches the state. Calls run one after the other. @param {import('../state/store.js').State} st */
  function syncDraw(st) {
    const want = st.step === 2 && st.view === 'map' ? /** @type {''|'draw'|'edit'} */ (st.tool || '') : '';
    if (want === applied && (want !== 'edit' || st.plot === pushed)) return;
    applied = want; pushed = st.plot;
    chain = chain.then(() => drawing.setTool(want, st.plot)).catch((e) => { console.error('draw tool:', e); applied = ''; S.set({ tool: '', plotError: t('err.draw') }); });
  }
  map.on('click', (e) => {
    const st = S.get();
    if (st.tool === 'draw' && st.step === 2) return;
    if (st.step === 1) { // the first click picks the site; later clicks ask first, so the site stays while the user looks around
      if (map.getLayer('dina-pin-dot') && map.queryRenderedFeatures(e.point, { layers: ['dina-pin-dot'] }).length) { backToSite(); return; }
      if (!st.site || confirm(t('mp.move'))) discover.chooseSite(ctx, 'map', [e.lngLat.lng, e.lngLat.lat]);
      return;
    }
    if (st.step === 2 && st.view === 'map') { // FEAT-03: click a side of the plot to mark it as the road side
      const i = edgeAt(map, st.plot, e.point);
      if (i >= 0 && i !== st.roadEdge) { S.checkpoint(); S.set({ roadEdge: i, roadConfirmed: true, ...(i === st.roadEdge2 ? { roadEdge2: -1 } : {}) }); announce(t('s.ann.side', { n: i + 1 })); }
    }
  });
  let clearTimer = 0;
  const siteTools = {
    tool: (/** @type {'draw'|'edit'} */ k) => S.set({ tool: S.get().tool === k ? '' : k, plotError: '' }),
    clear() {
      const st = /** @type {any} */ (S.get());
      if (!st.clearArm) { S.set(/** @type {any} */ ({ clearArm: true })); clearTimer = /** @type {any} */ (setTimeout(() => S.set(/** @type {any} */ ({ clearArm: false })), 3000)); announce(t('s.ann.clear')); return; }
      clearTimeout(clearTimer); S.checkpoint(); S.set(/** @type {any} */ ({ plot: [], plotError: '', clearArm: false, tool: 'draw' }));
    },
  };

  /* ---------- dialogs: built once, refilled when the language changes ---------- */
  /** True when the click is outside the dialog box (a backdrop click). */
  const outside = (/** @type {HTMLElement} */ d, /** @type {MouseEvent} */ e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  const mkDialog = (/** @type {string} */ id) => {
    /** @type {HTMLDialogElement} */
    const d = /** @type {any} */ (h('dialog', { id, class: 'dlg', 'aria-labelledby': id + '-t', onclick: (/** @type {any} */ e) => { if (e.target === d && outside(d, e)) d.close(); }, onclose: () => document.getElementById(d.dataset.opener ?? '')?.focus() }));
    document.body.append(d); return d;
  };
  const dlgSet = mkDialog('dlg-settings'), dlgHelp = mkDialog('dlg-help');
  const openDlg = (/** @type {HTMLDialogElement} */ d, /** @type {string} */ openerId) => { d.dataset.opener = openerId; d.showModal(); d.scrollTop = 0; /** @type {HTMLElement} */ (d.querySelector('h2')).focus({ preventScroll: true }); };
  const closeBtn = (/** @type {HTMLDialogElement} */ d) => h('div', { class: 'dlg-foot' }, h('button', { type: 'button', class: 'btn primary', onclick: () => d.close() }, t('btn.close')));
  function applyTheme(/** @type {string} */ v) { document.documentElement.dataset.theme = v; try { localStorage.setItem('dina.theme', v); } catch { /* private mode */ } retheme(map); drawing.recolour(); schedule(); }
  const radios = (/** @type {string} */ name, /** @type {string[][]} */ opts, /** @type {string} */ cur, /** @type {(v: string) => void} */ on) => h('div', {}, opts.map(([v, tx, lang]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === cur, onchange: () => on(v) }), h('span', { lang }, tx))));
  function fillSettings() {
    const a = /** @type {HTMLInputElement} */ (document.activeElement), had = dlgSet.contains(a) && a.name ? a.name + '|' + a.value : '';
    dlgSet.replaceChildren(h('h2', { id: 'dlg-settings-t', tabindex: -1 }, t('set.title')),
      h('fieldset', { class: 'seg' }, h('legend', {}, t('set.theme')), radios('theme', [['light', t('set.light')], ['dark', t('set.dark')]], document.documentElement.dataset.theme ?? 'light', applyTheme)),
      h('fieldset', { class: 'seg' }, h('legend', {}, t('set.lang')), radios('lang', [['en', 'English', 'en'], ['th', 'ไทย', 'th']], getLang(), setLang)),
      h('p', { class: 'hint' }, t('set.save')),
      h('div', { class: 'set-work' }, h('b', {}, t('set.work')), h('button', { type: 'button', class: 'btn ghost', onclick: () => ctx.startOver() }, t('btn.startover'))),
      closeBtn(dlgSet));
    if (had) { const [n, v] = had.split('|'); /** @type {HTMLElement|null} */ (dlgSet.querySelector(`input[name="${n}"][value="${v}"]`))?.focus(); }
  }
  function fillHelp() {
    dlgHelp.replaceChildren(h('h2', { id: 'dlg-help-t', tabindex: -1 }, t('help.title')), h('p', { class: 'tagline' }, t('app.tag')), h('p', {}, t('help.intro')), h('p', {}, h('a', { href: '/docs/', target: '_blank', rel: 'noopener' }, t('docs.t'))), // FEAT-38
     
      h('h3', { class: 'sub' }, t('help.how')), h('ol', { class: 'howto' }, IDS.map((_, i) => h('li', {}, h('b', {}, t(`step.${i + 1}.name`)), ' ', t(`step.${i + 1}.what`)))),
      h('h3', { class: 'sub' }, t('help.tips')), h('ul', {}, [1, 2, 3, 4].map((i) => h('li', {}, t('help.tip.' + i)))),
      h('h3', { class: 'sub' }, t('help.data')), h('ul', {}, [1, 2, 3, 4, ...(ANALYTICS.id ? [5] : [])].map((i) => h('li', {}, t('help.data.' + i)))),
      h('h3', { class: 'sub' }, t('help.chips')), h('ul', {}, ['ver', 'inf', 'asm', 'q'].map((k) => h('li', {}, t('help.chip.' + k)))),
      h('h3', { class: 'sub' }, t('help.gloss')), compare.glossary(), h('p', { class: 'hint' }, t('app.notice')), closeBtn(dlgHelp));
  }
  const plotCentre = () => { const p = S.get().plot; return /** @type {[number, number]} */ ([p.reduce((a, q) => a + q[0], 0) / (p.length || 1), p.reduce((a, q) => a + q[1], 0) / (p.length || 1)]); };
  ctx.startOver = () => {
    if (!confirm(t('btn.startover.confirm'))) return;
    dlgSet.close();
    S.reset(); // the live pipeline computes again after a reset
    checkZone(plotCentre(), schedule);
  };

  /* ---------- the shell ---------- */
  function go(/** @type {number} */ n) {
    const st = S.get();
    if (n < 1 || n > 6 || (n > st.step && reasonBlocked(st, n)) || (n > st.step + 1 && n > st.maxStep)) return;
    S.set({ step: n, view: /** @type {string} */ (DEFAULT_VIEW[n]), draft: [], plotError: '' });
    announce(t('ann.step', { n, name: t(`step.${n}.name`) })); view?.draw(); view?.title.focus({ preventScroll: true });
    if (n === 2) fitPlot(map, st.plot, reduced()); // after draw: the map may have been hidden (3D view) and must be resized first
    if (!wide()) window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
  }

  function build() {
    const updaters = /** @type {[HTMLElement, (st: any, c: any) => void][]} */ ([]);
    /* top bar */
    const stepBtns = IDS.map((_, i) => h('li', { class: 'st' }, h('button', { type: 'button', class: 'step', 'aria-label': t('step.aria', { n: i + 1, name: t(`step.${i + 1}.name`) }), onclick: () => go(i + 1) },
      h('span', { class: 'dot' }, h('b', {}, i + 1), icon('check', 14)), h('span', { class: 'st-l' }, t(`step.${i + 1}.short`)))));
    const logo = h('span', { class: 'plate' }, h('img', { class: 'logo', src: new URL('./assets/dina-logo@2x.png', import.meta.url).href, alt: 'DINA ดินา' }), h('img', { class: 'logo-sym', src: new URL('./assets/dina-symbol@2x.png', import.meta.url).href, alt: '', 'aria-hidden': 'true' })); // logo files are used as supplied
    const topbar = h('header', { class: 'topbar' }, h('div', { class: 'brand' }, logo, h('h1', { class: 'brand-n' }, t('app.name'))),
      h('nav', { 'aria-label': t('nav.progress') }, h('ol', { class: 'stepper' }, stepBtns)),
      h('div', { class: 'bar-actions' },
        h('button', { type: 'button', class: 'btn ghost', id: 'btn-home', onclick: () => showHome(), title: t('btn.home') }, icon('pin', 18), h('span', { class: 'bl' }, t('btn.home'))), // FEAT-21
        h('button', { type: 'button', class: 'btn ghost', id: 'btn-help', onclick: () => openDlg(dlgHelp, 'btn-help'), title: t('help.title') }, icon('help', 18), h('span', { class: 'bl' }, t('help.btn'))),
        h('button', { type: 'button', class: 'btn ghost icon-only', id: 'btn-settings', 'aria-label': t('set.title'), title: t('set.title'), onclick: () => openDlg(dlgSet, 'btn-settings') }, icon('gear', 20))));

    /* panel */
    const eyebrow = h('span', { class: 'eyebrow' }), fillBar = h('i'), prog = h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': 6, 'aria-label': t('nav.progress') }, fillBar);
    const title = h('h2', { id: 'step-title', tabindex: -1 }), what = h('p', { class: 'what' }), whyP = h('p', {}), why = h('details', { class: 'why' }, h('summary', {}, t('why.sum')), whyP);
    const summary = h('div', { class: 'sumrow' }), notice = h('div', { class: 'note warn problem', role: 'alert' }), body = h('div', { class: 'p-body' });
    notice.hidden = true;
    VIEWS.forEach((v) => { const el = h('section', { class: 'view', 'aria-labelledby': 'step-title' }); body.append(el); updaters.push([el, v.mount(el, ctx)]); });
    const hint = h('p', { class: 'blocked', role: 'status' }), back = h('button', { type: 'button', class: 'btn', onclick: () => go(S.get().step - 1) }, icon('left', 16), t('btn.back')),
      next = h('button', { type: 'button', class: 'btn primary', id: 'btn-primary', onclick: () => { const n = S.get().step; if (n === 6) ctx.openReport(); else go(n + 1); } });
    const panel = h('aside', { class: 'panel', 'aria-label': t('nav.panel') },
      h('div', { class: 'p-scroll' }, h('div', { class: 'p-head' }, h('div', { class: 'p-meta' }, eyebrow, prog), title, what, why), summary, notice, body),
      h('footer', { class: 'p-foot' }, hint, h('div', { class: 'row' }, back, next)));

    /* canvas: the real map, then the 3D and plan views drawn over it */
    const svg3 = s('svg', { class: 'layer', role: 'img', tabindex: 0 }), svgPl = s('svg', { class: 'layer plan', role: 'img', preserveAspectRatio: 'xMidYMid meet' });
    const pedit = mountPlanEdit(S, svgPl, (preview) => { const c = vm(); if (c) renderPlan(svgPl, S.get(), c, { preview }); }); // FEAT-30: edit rooms on the plan
    const viewSeg = h('fieldset', { class: 'vseg' }, h('legend', { class: 'sr' }, t('cv.view')));
    const floorBar = h('fieldset', { class: 'vseg floors' }, h('legend', { class: 'sr' }, t('cv.floor')));
    const tools = h('div', { class: 'tools', role: 'group', 'aria-label': t('cv.tools') });
    const rotBar = h('div', { class: 'rotbar', role: 'group', 'aria-label': t('cv.rot') },
      h('button', { type: 'button', class: 'btn sm', onclick: () => S.set({ rot: S.get().rot - 90 }) }, icon('rotl', 16), t('cv.left')), h('button', { type: 'button', class: 'btn sm', onclick: () => S.set({ rot: S.get().rot + 90 }) }, t('cv.right'), icon('rotr', 16)));
    const siteBtn = h('button', { type: 'button', class: 'btn sm site-btn', onclick: () => backToSite() }, icon('pin', 16), t('mp.back')); // FEAT-37
    const cap = h('p', { class: 'cap' }), cvHint = h('p', { class: 'cv-hint', role: 'status' });
    const legendUl = h('ul'), legend = h('details', { class: 'legend', open: matchMedia('(min-width:1440px)').matches }, h('summary', {}, t('lg.title')), legendUl);
    const canvas = h('main', { class: 'canvas', id: 'canvas', tabindex: -1, 'aria-label': t('cv.aria') }, mapEl, svg3, svgPl, viewSeg, cvHint, tools, floorBar, pedit.el, rotBar, siteBtn, legend, cap);
    shell.replaceChildren(h('a', { class: 'skip', href: '#canvas' }, t('nav.skip')), h('div', { class: 'banner', role: 'note' }, t('app.notice')), topbar, h('div', { class: 'work' }, panel, canvas));

    // 3D: drag or arrow keys turn the view
    svg3.addEventListener('pointerdown', (e) => {
      let x = e.clientX; svg3.setPointerCapture(e.pointerId);
      const mv = (/** @type {PointerEvent} */ ev) => { S.set({ rot: S.get().rot + (ev.clientX - x) * 0.4 }); x = ev.clientX; };
      const end = () => { svg3.removeEventListener('pointermove', mv); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) svg3.removeEventListener(n, end); };
      svg3.addEventListener('pointermove', mv); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) svg3.addEventListener(n, end);
    });
    svg3.addEventListener('keydown', (e) => { const d = /** @type {Record<string, number>} */ ({ ArrowLeft: -15, ArrowRight: 15 })[e.key]; if (d) { e.preventDefault(); S.set({ rot: S.get().rot + d }); } });
    document.addEventListener('keydown', onKey);

    const tool = (/** @type {string} */ ic, /** @type {string} */ label, /** @type {() => void} */ fn, /** @type {{ on?: boolean, off?: boolean }} */ o = {}) => h('button', { type: 'button', class: 'btn tool' + (o.on ? ' on' : ''), 'aria-pressed': o.on == null ? null : String(!!o.on), disabled: o.off, 'aria-label': label, title: label, onclick: fn }, icon(ic, 18), h('span', { class: 'tl' }, label));
    const legendItems = (/** @type {import('../state/store.js').State} */ st) => { // third value: 'line', 'dash' or 'heavy' draws a line swatch
      /** @type {string[][]} */ const L = [];
      if (st.step >= 2) L.push(['var(--scene-plot)', t('lg.plot'), 'line'], ['var(--scene-road-facing)', t('lg.road'), 'heavy']);
      if (st.step >= 3) L.push(['var(--scene-setback)', t('lg.setback'), 'dash'], ['color-mix(in srgb, var(--scene-envelope) 25%, transparent)', t('lg.env')]);
      if (st.step >= 5) L.push([`var(--scene-design-${st.opt.toLowerCase()})`, t('pp.name.' + st.opt)]);
      return L;
    };

    function draw() {
      queued = false;
      const st = S.get(), c = vm(), n = st.step;
      // FEAT-36: until the user picks another shape, the proposal shows; a shape that no longer fits gives way to it
      if (c?.best && st.opt !== c.best && (!st.optPicked || !c.opts[/** @type {'A'} */ (st.opt)])) { S.set({ opt: c.best, optPicked: false, floor: null }); return; }
      document.title = `${t(`step.${n}.name`)} · ${t('app.name')}`;
      const allowed = viewsFor(n); if (!allowed.includes(st.view)) { S.set({ view: allowed[0] }); return; }
      syncDraw(st);
      eyebrow.textContent = t('step.of', { n, total: 6 }); fillBar.style.width = (n / 6 * 100) + '%'; prog.setAttribute('aria-valuenow', String(n)); prog.setAttribute('aria-valuetext', t('step.of', { n, total: 6 }));
      title.textContent = t(`step.${n}.name`); what.textContent = t(`step.${n}.what`); whyP.textContent = t(`step.${n}.why`);
      updaters.forEach(([el, up], i) => { el.hidden = i + 1 !== n; if (i + 1 === n) up(st, c); });
      stepBtns.forEach((li, i) => {
        const b = /** @type {HTMLButtonElement} */ (li.firstChild), done = i + 1 < n; if (i + 1 === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
        li.classList.toggle('done', done); li.classList.toggle('now', i + 1 === n); li.classList.toggle('reached', i + 1 <= n); b.disabled = i + 1 > n && (!!reasonBlocked(st, i + 1) || (i + 1 > n + 1 && i + 1 > st.maxStep));
        b.title = t(`step.${i + 1}.name`);
      });
      const sum = [], sb = (/** @type {string} */ txt, /** @type {number} */ to) => h('button', { type: 'button', class: 'sumchip', onclick: () => go(to) }, txt, h('span', { class: 'edit' }, icon('draw', 12), t('btn.edit')));
      if (n >= 3 && st.plot.length >= 3) sum.push(sb(t('sum.plot', { a: fmt(area(plotMetres(st.plot))), w: fmt(st.roadWidth, st.roadWidth % 1 ? 1 : 0) }), 2));
      if (n >= 5) sum.push(sb(t('sum.intent', { type: t('i.type.' + st.intent.type), n: st.intent.floors }), 4));
      summary.replaceChildren(...sum); summary.hidden = !sum.length;
      const pb = n >= 3 ? problemOf(st) : '', pk = pb + getLang() + (pb === 'engine' ? /** @type {any} */ (st.result).error : '');
      if (notice.dataset.k !== pk) { // blocking problems: say what is wrong and give one button to fix it
        notice.dataset.k = pk;
        const msg = pb === 'road' ? t('err.road') : pb === 'crash' ? t('err.worker') : pb === 'engine' ? t('err.engine', { e: engineText(/** @type {any} */ (st.result).error) }) : '';
        // a dead worker cannot restart; reload keeps the plot and inputs (they live in the hash)
        const act = pb === 'crash' ? [t('err.retry'), () => location.reload()] : pb ? [t('err.road.btn'), () => go(2)] : null;
        notice.replaceChildren(...(act ? [icon('alert', 18), h('div', {}, h('p', {}, msg), h('button', { type: 'button', class: 'btn sm', onclick: act[1] }, act[0]))] : []));
      }
      notice.hidden = !pb;
      const why1 = reasonBlocked(st, n + 1);
      back.disabled = n === 1; next.disabled = (n < 6 && !!why1) || (n === 6 && !c?.opts[/** @type {'A'} */ (st.opt)]);
      next.replaceChildren(...(n < 6 ? [t('btn.next', { name: t(`step.${n + 1}.${phone() ? 'short' : 'name'}`) }), icon('right', 16)] : [icon('export', 16), t('btn.export')]));
      const hk = n < 6 && why1 ? why1 : ''; if (hint.dataset.k !== hk) { hint.dataset.k = hk; hint.replaceChildren(...(hk ? [icon('info', 14), ' ', hk] : [])); } hint.hidden = !(n < 6 && why1 && n > 1);
      if (viewSeg.dataset.k !== allowed.join()) {
        viewSeg.dataset.k = allowed.join();
        viewSeg.replaceChildren(h('legend', { class: 'sr' }, t('cv.view')), h('div', {}, allowed.map((v) => h('label', {}, h('input', { type: 'radio', name: 'view', value: v, onchange: () => S.set({ view: v }) }), h('span', {}, t('view.' + v))))));
      }
      viewSeg.hidden = allowed.length < 2;
      viewSeg.querySelectorAll('input').forEach((i) => { i.checked = i.value === st.view; });
      const wasHidden = mapEl.hidden; mapEl.hidden = st.view !== 'map'; if (wasHidden && !mapEl.hidden) map.resize();
      svg3.style.display = st.view === '3d' ? '' : 'none'; svgPl.style.display = st.view === 'plan' ? '' : 'none';
      mapEl.classList.toggle('drawing', n === 2 && st.tool === 'draw');
      rotBar.hidden = st.view !== '3d';
      legend.hidden = n === 1 || st.view === 'plan'; legendUl.replaceChildren(...legendItems(st).map(([col, tx, k]) => h('li', {}, h('i', k ? { class: 'line' + (k === 'dash' ? ' dash' : k === 'heavy' ? ' heavy' : ''), style: 'border-color:' + col } : { style: 'background:' + col }), tx)));
      const showTools = n === 2 && st.view === 'map'; tools.hidden = !showTools;
      if (showTools) tools.replaceChildren(
        tool('draw', t('tl.draw'), () => siteTools.tool('draw'), { on: st.tool === 'draw' }), tool('move', t('tl.move'), () => siteTools.tool('edit'), { on: st.tool === 'edit' }),
        tool('undo', t('tl.undo'), () => S.undo(), { off: !st.undoN }), tool('redo', t('tl.redo'), () => S.redo(), { off: !st.redoN }),
        tool('trash', /** @type {any} */ (st).clearArm ? t('tl.clear2') : t('tl.clear'), siteTools.clear));
      const blocked = n >= 3 && c && c.env.blocked;
      const cvText = n === 1 && !st.site ? t('cv.h1') : n === 2 && st.view === 'map' ? (st.tool === 'draw' ? t('cv.draw') : st.tool === 'edit' ? t('cv.edit') : t('cv.idle')) : blocked ? engineText(/** @type {string} */ (c?.env.blocked)) : n >= 3 && n < 5 && st.view === '3d' && c && c.env.cap == null ? t('iso.env.note') : '';
      const cvAll = [cvText, mapFail && st.view === 'map' ? t('err.map') : ''].filter(Boolean).join(' ');
      if (cvHint.textContent !== cvAll) cvHint.textContent = cvAll;
      cvHint.hidden = !cvAll; canvas.classList.toggle('is-plan', st.view === 'plan'); canvas.classList.toggle('has-tools', showTools);
      /** @type {any} */ let lvl = null;
      if (st.view === '3d') renderIso(svg3, st, c);
      else if (st.view === 'plan' && c) lvl = renderPlan(svgPl, st, c);
      siteBtn.hidden = st.view !== 'map' || !st.site;
      pedit.sync(st, c?.opts[/** @type {'A'} */ (st.opt)]);
      floorBar.hidden = st.view !== 'plan' || !c || !c.opts[st.opt];
      if (c && st.view === 'plan' && c.opts[st.opt]) {
        const o = c.opts[st.opt], rows = planRows(o.rows, o.layout), idx = st.floor === null ? Math.max(0, rows.findIndex((/** @type {any} */ r) => r.typical)) : Math.min(st.floor, rows.length - 1), k = st.opt + '|' + rows.map((/** @type {any} */ r) => r.short).join(); // FEAT-29: floors with their own spaces get their own button
        if (floorBar.dataset.k !== k) { floorBar.dataset.k = k; floorBar.replaceChildren(h('legend', { class: 'sr' }, t('cv.floor')), h('div', {}, rows.map((/** @type {any} */ r, /** @type {number} */ i) => h('label', {}, h('input', { type: 'radio', name: 'floor', value: i, onchange: () => S.set({ floor: i }) }), h('span', {}, r.short))))); }
        floorBar.querySelectorAll('input').forEach((inp, i) => { inp.checked = i === idx; });
      }
      const showPlot = !(applied === 'edit' && n === 2), lk = [st.plot, st.roadEdge, st.roadEdge2, st.step, st.site, st.result, c, showPlot];
      if (installed && st.view === 'map' && (!layerKey || lk.some((v, i) => v !== /** @type {any[]} */ (layerKey)[i]))) { layerKey = lk; updateLayers(map, st, c, showPlot); }
      const on3d = installed && layer3d.sync(st, c, reduced());
      if (installed) setBuildingsHidden(map, on3d ? st.plot : null); // FEAT-16a
      cap.textContent = st.view === 'plan' ? (lvl ? t('cap.plan', { l: rowLabel(lvl), a: fmt(lvl.per), n: lvl.floors }) : '') : t(st.view === 'map' && on3d ? 'cap.map3' : 'cap.' + st.view);
      const zt = zone.status === 'idle' ? '' : discover.zoneParts().join(' ');
      if (statusEl.textContent !== zt) statusEl.textContent = zt;
      notify(st);
    }
    view = { draw, title, canvas };
  }

  /** Keyboard: undo and redo for the plot (step 2, map view). */
  function onKey(/** @type {KeyboardEvent} */ e) {
    const st = S.get(), tag = /** @type {HTMLElement} */ (e.target).tagName;
    if (st.step !== 2 || st.view !== 'map' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) S.redo(); else S.undo(); } else if (mod && key === 'y') { e.preventDefault(); S.redo(); }
  }

  function notify(/** @type {import('../state/store.js').State} */ st) {
    // FEAT-30: room edits belong to one plan: another plot, type or list of spaces drops them
    const plateKey = (/** @type {any} */ x) => { const i = toInputs(x); return JSON.stringify({ ...i, edits: 0, toggles: 0, intent: { ...i.intent, targetFloors: 0, target: 0, slim: 0 } }); }; // a taller or slimmer building keeps the edits that still fit
    if (st.edits === prev.edits && Object.keys(st.edits).length && plateKey(st) !== plateKey(prev)) queueMicrotask(() => S.set(/** @type {any} */ ({ edits: {} })));
    if (st.step === prev.step) {
      if (st.plot !== prev.plot && st.plot.length >= 3) { const a = area(plotMetres(st.plot)); announce(t('ann.plot', { a: fmt(a), r: fmt(a / 1600, 2) })); }
      else if ((st.intent !== prev.intent || st.env !== prev.env || st.roadWidth !== prev.roadWidth) && st.step >= 3) announce(t('ann.recalc'));
    }
    prev = st;
  }

  /* FEAT-21/22: the home page (lazy chunk) and the sample tour */
  let homeOff = /** @type {null|(() => void)} */ (null);
  async function showHome() {
    homeOff?.();
    const el = document.body.appendChild(h('div', { id: 'home' }));
    const behind = ['shell', 'map'].map((id) => document.getElementById(id)).filter((x) => x), hide = (/** @type {boolean} */ on) => behind.forEach((x) => { /** @type {HTMLElement} */ (x).inert = on; });
    hide(true); // the home page covers the app: keyboard and screen readers stay on it
    const { mountHome } = await import('./views/home.js');
    const close = () => { off(); el.remove(); hide(false); homeOff = null; };
    const off = mountHome(el, {
      onSample: async () => { close(); (await import('./tour.js')).startTour(ctx); view?.draw(); fitPlot(map, S.get().plot, reduced()); checkZone(plotCentre(), schedule); }, // the sample is not at the start view
      onStart: () => { close(); go(1); },
    });
    homeOff = close;
    /** @type {HTMLElement|null} */ (el.querySelector('h1'))?.focus?.({ preventScroll: true });
  }

  const ro = new ResizeObserver(() => { map.resize(); view?.draw(); });
  function start() { document.removeEventListener('keydown', onKey); build(); ro.disconnect(); ro.observe(/** @type {any} */ (view).canvas); fillSettings(); fillHelp(); view?.draw(); }
  onLang(start);
  S.subscribe(schedule);
  start();
  const st0 = S.get();
  if (st0.step > 1) fitPlot(map, st0.plot, true); // a shared link opens on its plot
  checkZone(plotCentre(), schedule);
  if (!plotFromHash) discover.snapSite(ctx, plotCentre(), S.get().plot); // the demo plot should not sit on the road
  if (!location.hash || location.hash === '#') showHome(); // FEAT-21: a fresh visit opens on the home page
}
