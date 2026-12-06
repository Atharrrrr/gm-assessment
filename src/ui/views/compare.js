// @ts-check
// FEAT-08 / FEAT-09 / FEAT-17 (report): step 6. Compare the options (A, B and, when the engine gives it, C) and export a report built from the engine output.
import { h, s, chip, tagChip, fmt } from '../dom.js';
import { engineText, checkLabel, noteText } from '../checks.js';
import { ruleView } from './rules.js';
import { ruleValue } from '../format.js';
import { t, has, getLang, locale } from '../i18n.js';
import { bbox, centroid, edgeLengths } from '../geom.js';
import { render as renderIso } from '../render/iso3d.js';
import { zone } from '../zone.js';
import { second } from '../../state/store.js';

/** id, unit, getter. Labels come from cmp.<id>, hints from cmp.<id>.t. @type {[string, string, (o: any) => number][]} */
const ROWS = [
  ['gfa', 'm²', (o) => Math.round(o.GFA)], ['far', '', (o) => +o.FAR.toFixed(2)], ['floors', '', (o) => o.floors], ['height', 'm', (o) => Math.round(o.height * 10) / 10],
  ['units', '', (o) => o.units], ['park', '', (o) => o.parkProv], ['open', '%', (o) => Math.round(o.open * 10) / 10], ['pass', 'of', (o) => o.pass],
];
/** The options that exist, in order. C is missing when the engine gives no twin design. @param {any} c */
const present = (c) => /** @type {string[]} */ (['A', 'B', 'C'].filter((k) => c.opts[k]));
const GL = ['plot', 'rai', 'road', 'setback', 'envelope', 'far', 'osr', 'gfa', 'open', 'podium', 'core', 'plane', 'plan', 'act', 'highrise', 'xl'];
export const num = (/** @type {number} */ v) => fmt(v, Number.isInteger(v) ? 0 : Number.isInteger(v * 10) ? 1 : 2);
export const sign = (/** @type {number} */ d) => (d > 0 ? '+' : d < 0 ? '−' : '') + num(Math.round(Math.abs(d) * 100) / 100);
export const glossary = () => h('dl', { class: 'dl gloss' }, GL.flatMap((k) => [h('dt', {}, t('gl.' + k)), h('dd', {}, t('gl.' + k + '.d'))]));
/** A sentence that names the option with more floor area and uses absolute numbers. Under 2 % apart it says "about the same". @param {any} c */
export function meaning(c) {
  const a = c.opts.A, b = c.opts.B, k = { pa: a.pass, ta: a.total, pb: b.pass, tb: b.total };
  const od = Math.abs(a.open - b.open), more = a.open > b.open ? 'A' : 'B';
  const open = od < 0.5 ? t('cmp.open.same') : t('cmp.open.more', { o: t('cmp.optname', { k: more }), g: num(Math.round(od * 10) / 10) });
  const hi = a.GFA >= b.GFA ? 'A' : 'B', lo = hi === 'A' ? b : a, dg = Math.abs(a.GFA - b.GFA);
  const x = c.opts.C, tail = x ? ' ' + t('cmp.says.c', { g: fmt(x.GFA), o: fmt(x.open, 1), p: x.pass, n: x.total }) : ''; // C gets its own plain sentence
  if (dg / Math.max(a.GFA, b.GFA, 1) < 0.02) return t('cmp.says.same', { open, ...k }) + tail;
  return t('cmp.says2', { a: t('cmp.optname', { k: hi }), b: t('cmp.optname', { k: hi === 'A' ? 'B' : 'A' }), d: fmt(dg), p: Math.round(100 * dg / (lo.GFA || 1)), open, ...k }) + tail;
}

/** Plot outline with a dimension line and end ticks on each side. @param {[number, number][]} plot metres, y down @param {number} edge */
function plotDims(plot, edge) {
  const bb = bbox(plot), w = bb.x1 - bb.x0 || 1, hh = bb.y1 - bb.y0 || 1, k = Math.min(120 / w, 70 / hh), ox = (190 - w * k) / 2, oy = (110 - hh * k) / 2, n = plot.length;
  const q = plot.map((v) => /** @type {[number, number]} */ ([(v[0] - bb.x0) * k + ox, (v[1] - bb.y0) * k + oy])), cen = centroid(q), ls = edgeLengths(plot), out = [];
  q.forEach((a, i) => {
    const b = q[(i + 1) % n], ux = b[0] - a[0], uy = b[1] - a[1], l = Math.hypot(ux, uy) || 1; let nx = -uy / l, ny = ux / l;
    if (nx * ((a[0] + b[0]) / 2 - cen[0]) + ny * ((a[1] + b[1]) / 2 - cen[1]) < 0) { nx = -nx; ny = -ny; }
    const A = [a[0] + nx * 8, a[1] + ny * 8], B = [b[0] + nx * 8, b[1] + ny * 8];
    out.push(s('line', { x1: A[0], y1: A[1], x2: B[0], y2: B[1], class: 'dim', style: 'stroke-width:.6' }));
    [A, B].forEach((e) => out.push(s('line', { x1: e[0] - 2, y1: e[1] + 2, x2: e[0] + 2, y2: e[1] - 2, class: 'dim', style: 'stroke-width:.8' })));
    if (l > 26) out.push(s('text', { x: (A[0] + B[0]) / 2 + nx * (6 + Math.abs(nx) * 9), y: (A[1] + B[1]) / 2 + ny * 6 + 2.5, 'text-anchor': 'middle', class: 'pd-t', text: fmt(ls[i], 1) }));
  });
  const r = q[edge % n], r2 = q[(edge + 1) % n];
  return s('svg', { viewBox: '0 0 190 110', class: 'plotdim', role: 'img', 'aria-label': t('rep.plotdim') },
    s('polygon', { points: q.map((v) => v.join(',')).join(' '), class: 'pd-plot' }), s('line', { x1: r[0], y1: r[1], x2: r2[0], y2: r2[1], class: 'pd-road' }), ...out);
}

/** FEAT-15: the plain data behind the extra report parts, so tests need no DOM. Infinity or null means "no limit" or "—".
 * @param {any} c view model */
export function reportData(c) {
  const e = c.env, lim = (/** @type {any} */ v, /** @type {string} */ u) => (typeof v === 'number' && Number.isFinite(v) ? `${fmt(v, 1)} ${u}` : t('rep.nolimit'));
  const env = e.blocked ? [[t('rep.e.regime'), t('rep.e.blocked')]] : [
    [t('rep.e.law'), lim(e.hLaw, 'm')], [t('rep.e.drawn'), lim(e.hMax, 'm')], [t('rep.e.far'), e.farZ == null ? '—' : lim(e.farZ, 'm')],
    [t('rep.e.gfa'), lim(e.gfaMax, 'm²')], [t('rep.e.regime'), t(e.regime === 'low' ? 'rep.e.low' : 'rep.e.tall')]];
  const of = (/** @type {string} */ k) => c.opts[k];
  const mark = (/** @type {any} */ x) => (!x ? '—' : x.info ? 'i' : x.pass ? '✓' : '✗');
  const lab = (/** @type {any} */ x) => (x.raw ? checkLabel(x.raw) : x.label);
  // One row per check with both marks (half the height of two lists). Rows match by label without the per-option numbers in
  // brackets (ids repeat within an option, e.g. two EIA checks); the comparison table above holds the numbers.
  const key = (/** @type {string} */ l) => l.replace(/\s*\([^)]*\d[^)]*\)/g, '');
  /** @type {Map<string, {label: string, a: string, b: string, c: string}>} */ const rows = new Map();
  for (const [k, list] of /** @type {const} */ ([['a', of('A').checks], ['b', of('B').checks], ['c', of('C')?.checks ?? []]])) for (const x of list) {
    const l = lab(x), r = rows.get(key(l)) ?? { label: l, a: '—', b: '—', c: '—' };
    if (r.label !== l) r.label = key(l); // the two options differ only in their numbers
    r[k] = mark(x); rows.set(key(l), r);
  }
  const checks = [...rows.values()];
  // Each assumption once: shared by all options without a label, else labelled with the options it applies to ("Option A, B: ...").
  const ns = present(c).map((k) => /** @type {[string, string[]]} */ ([k, of(k).notes.map(noteText)]));
  /** @type {Map<string, string[]>} */ const by = new Map();
  for (const [k, l] of ns) for (const n of new Set(l)) by.set(n, [...(by.get(n) ?? []), k]);
  const all = [...by].filter(([, ks]) => ks.length === ns.length).map(([n]) => n);
  const notes = [...all, ...[...by].filter(([, ks]) => ks.length < ns.length).map(([n, ks]) => `${t('cmp.opt', { k: ks.join(', ') })}: ${n}`)];
  return { env, checks, notes };
}

/** @param {import('../../state/store.js').State} st @param {any} c */
function report(st, c) {
  const ks = present(c), frag = document.createDocumentFragment(), d = reportData(c);
  const place = t('res.map.name'); // FEAT-25: the sample-place list is gone; a site is always a point picked on the map
  const ring = c.plot.map((/** @type {[number, number]} */ v) => c.toSvg(v));
  frag.append(h('div', { class: 'letterhead' }, h('img', { src: new URL('../assets/dina-logo-print.png', import.meta.url).href, alt: 'DINA ดินา' }), h('p', { class: 'lh-sub' }, t('rep.sub'))),
    h('h2', { id: 'rep-title', tabindex: -1 }, t('rep.title')), h('p', { class: 'banner-in' }, t('app.notice')),
    h('p', {}, t('rep.date', { d: new Date().toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }), s: place, z: c.zone?.code || zone.code || 'ย.10' })), c.zone?.useChecked === false ? h('p', { class: 'inline-warn' }, t('f23.zone.preview')) : '',
    h('h3', {}, t('rep.h1')), h('div', { class: 'plotrow' }, h('p', {}, t('rep.plot', { a: fmt(c.A), r: fmt(c.rai, 2), n: st.roadEdge + 1, l: fmt(c.lengths[c.fe], 1), w: fmt(st.roadWidth, 1) }), ' ', st.roadWidthEdited ? t('rep.set') : chip(t('chip.assumed'), 'assumed'),
      second(st) >= 0 ? [' ', t('rep.plot2', { n: second(st) + 1, w: fmt(st.roadWidth2, 1) }), ' ', st.roadWidth2Edited ? t('rep.set') : chip(t('chip.assumed'), 'assumed')] : ''), plotDims(ring, c.fe)),
    h('h3', {}, t('rep.h2')), h('ul', { class: 'rep-rules' }, c.rules.filter((/** @type {any} */ r) => r.applies && r.tag !== 'Q').slice(0, 8).map((/** @type {any} */ r) => { const x = ruleView(r), src = `${x.instr}, ${x.article}`; return h('li', {}, `${x.name}: ${typeof r.value === 'number' ? ruleValue({ value: x.value, unit: x.unit }) : ''}`, ' ', h('small', {}, /^https?:\/\//.test(r.url) ? h('a', { href: r.url, target: '_blank', rel: 'noopener' }, src) : src, ' '), tagChip(r.tag)); })),
    h('h3', {}, t('rep.h5')), h('table', { class: 'cmp rep-env' }, h('tbody', {}, d.env.map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, v))))),
    // the sketches sit with the allowed shape: they fill page 1, so the report stays within 2 A4 pages in Thai too
    h('div', { class: 'rep-pair', style: `grid-template-columns:repeat(${ks.length},1fr)` }, ks.map((k) => h('figure', { class: 'rep-fig' }, sketch(st, c, k), h('figcaption', {}, t('cmp.opt', { k }))))),
    h('h3', {}, t('rep.h3'), ' ', chip(t('chip.concept'), 'info')),
    h('table', { class: 'cmp' }, h('thead', {}, h('tr', {}, ['', t('rep.optA'), t('rep.optB'), ...(ks.length > 2 ? [t('rep.optC')] : [])].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, ROWS.map(([id, u, f]) => h('tr', {}, h('th', { scope: 'row' }, t('cmp.' + id)), ks.map((k) => h('td', {}, num(f(c.opts[k])) + ' ' + unit(u, c.opts[k]))))))),
    h('h3', {}, t('rep.h6')), h('table', { class: 'cmp rep-ck' }, h('thead', {}, h('tr', {}, ['', ...ks].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, d.checks.map((/** @type {any} */ x) => h('tr', {}, h('th', { scope: 'row' }, x.label), ks.map((k) => h('td', { class: 'mk' }, x[k.toLowerCase()])))))),
    h('h3', {}, t('rep.h7')), h('ul', { class: 'rep-notes' }, d.notes.map((/** @type {string} */ n) => h('li', {}, n))),
    h('h3', {}, t('rep.h4')), h('p', {}, meaning(c)), h('p', { class: 'hint' }, t('rep.words')));
  return frag;
}
/** FEAT-15: a small 3D sketch of one option, drawn as SVG (no WebGL) so it prints. The svg is not on screen yet, so the renderer uses its 800 x 600 default size. */
function sketch(/** @type {any} */ st, /** @type {any} */ c, /** @type {string} */ k) {
  const svg = s('svg', { viewBox: '0 0 800 600', role: 'img', 'aria-label': t('cmp.opt', { k }) });
  renderIso(svg, { ...st, opt: k, rot: 180, step: Math.max(st.step, 5) }, c, { bare: true });
  return svg;
}
const unit = (/** @type {string} */ u, /** @type {any} */ o) => (u === 'of' ? t('cmp.of7', { n: o.total }) : u);

/** The report as a JSON object (machine keys and text stay in English, whatever the UI language). FEAT-18: agent-readable export.
 *  @param {import('../../state/store.js').State} st @param {any} c */
export function reportJson(st, c) {
  const fin = (/** @type {any} */ v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v ?? null); // JSON has no NaN or Infinity
  const strip = ({ color, F, cover, podium, ...o }) => ({ ...o, FAR: +o.FAR.toFixed(2), rows: o.rows.map((/** @type {any} */ r) => ({ label: r.label, floors: r.floors, total: r.total })),
    checks: o.checks.map((/** @type {any} */ k) => ({ id: k.id, label: k.raw.label, pass: k.raw.pass === 'info' ? null : k.pass, measured: fin(k.raw.measured), limit: fin(k.raw.limit), unit: k.raw.unit ?? '' })),
    notes: (o.notes ?? []).map((/** @type {any} */ n) => ({ code: n.code, text: n.text })) });
  const e = c.env;
  return { schema: 'dina/1', note: t('json.note'), lang: getLang(), plot: { corners_lnglat: st.plot, area_m2: Math.round(c.A), rai: +c.rai.toFixed(2) },
    road: { side: st.roadEdge + 1, width_m: st.roadWidth, width_assumed: !st.roadWidthEdited },
    road2: second(st) >= 0 ? { side: second(st) + 1, width_m: st.roadWidth2, width_assumed: !st.roadWidth2Edited } : null,
    zone: c.zone ?? null, inputs: st.intent, ruleSet: c.ruleSetVersion, ruleSetUrl: '/rules/bkk-2556-y10.v1.json',
    rules: c.rules.filter((/** @type {any} */ r) => r.applies).map(({ id, nameEn, nameTh, value, unit, instrument, article, url, tag, applies }) => ({ id, nameEn, nameTh, value: fin(value), unit, instrument, article, url, tag, applies })),
    envelope: { regime: e.regime ?? null, blocked: e.blocked, top_drawn_m: fin(e.hMax), top_legal_m: fin(e.hLaw), far_line_m: fin(e.farZ), max_floor_area_m2: fin(e.gfaMax), volume_m3: fin(e.volume) },
    options: Object.fromEntries(['A', 'B', 'C'].filter((k) => c.opts[k]).map((k) => [k, strip(c.opts[k])])) }; // C only when the engine gives it
}
function download(/** @type {any} */ json) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }));
  const a = h('a', { href: url, download: 'dina-site-report.json' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, ctx) {
  const { store } = ctx;
  document.querySelectorAll('dialog.dlg-report').forEach((d) => d.remove());
  const body = h('div', { class: 'report' });
  /** @type {HTMLDialogElement} */
  const dlg = /** @type {any} */ (h('dialog', { 'aria-labelledby': 'rep-title', class: 'dlg dlg-report', onclick: (/** @type {any} */ e) => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); } } }, body,
    h('div', { class: 'dlg-foot noprint' }, h('button', { type: 'button', class: 'btn', onclick: () => { const c = ctx.vm(); if (c?.opts.A && c.opts.B) download(reportJson(store.get(), c)); } }, t('rep.json')),
      h('button', { type: 'button', class: 'btn', onclick: async () => { try { await document.fonts.ready; } catch { /* old browser */ } if (!dlg.open) dlg.showModal(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); print(); } }, t('rep.print')),
      h('button', { type: 'button', class: 'btn primary', onclick: () => dlg.close() }, t('btn.close')))));
  document.body.append(dlg);
  ctx.openReport = () => { const c = ctx.vm(); if (!c?.opts.A || !c.opts.B) return; body.replaceChildren(report(store.get(), c)); dlg.showModal(); dlg.scrollTop = 0; document.getElementById('rep-title')?.focus({ preventScroll: true }); };
  const tbl = h('div', { class: 'cmp-scroll', tabindex: 0, role: 'region', 'aria-label': t('cmp.t') }), says = h('p', { class: 'says' }), prev = ['A', 'B', 'C'].map((k) => ({ k, svg: s('svg', { class: 'pv-svg', 'aria-hidden': 'true' }) }));
  const previews = h('div', { class: 'previews', role: 'group', 'aria-label': t('cmp.show') }, prev.map((p) => h('button', { type: 'button', class: 'pv', 'data-k': p.k, onclick: () => store.set({ opt: p.k, floor: null }) }, p.svg,
    h('span', { class: 'pv-cap' }, h('i', { class: 'sw', style: 'background:var(--scene-design-' + p.k.toLowerCase() + ')' }), t('cmp.opt', { k: p.k })))));
  el.append(previews, h('div', { class: 'row between' }, h('h3', { class: 'sub' }, t('cmp.t')), chip(t('chip.concept'), 'info')), tbl,
    h('fieldset', { class: 'seg' }, h('legend', {}, t('cmp.show')), h('div', {}, ['A', 'B', 'C'].map((k) => h('label', { 'data-k': k }, h('input', { type: 'radio', name: 'cmp-opt', value: k, onchange: () => store.set({ opt: k, floor: null }) }), h('span', {}, t('cmp.opt', { k })))))),
    h('section', { class: 'card says-card' }, h('h3', { class: 'card-t' }, t('cmp.means')), says),
    h('details', { class: 'more' }, h('summary', {}, t('cmp.words')), glossary()),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => ctx.startOver() }, t('btn.startover')));
  let pvKey = /** @type {any} */ ({});
  return (/** @type {import('../../state/store.js').State} */ st, /** @type {any} */ c) => {
    const both = c && c.opts.A && c.opts.B;
    previews.hidden = !both;
    const ks = c ? present(c) : [];
    previews.style.gridTemplateColumns = `repeat(${Math.max(ks.length, 2)},1fr)`;
    [...previews.children].forEach((e) => { e.hidden = !ks.includes(/** @type {HTMLElement} */ (e).dataset.k ?? ''); });
    el.querySelectorAll('fieldset.seg label').forEach((e) => { /** @type {HTMLElement} */ (e).hidden = !!c && !ks.includes(/** @type {HTMLElement} */ (e).dataset.k ?? ''); });
    if (!both) { tbl.textContent = c ? (engineText(c.missing.A ?? c.missing.B) ?? t('r.nodraw')) : t('r.nodraw'); says.textContent = ''; return; }
    const pk = document.documentElement.dataset.theme, redraw = pvKey.c !== c || pvKey.t !== pk; pvKey = { c, t: pk };
    prev.forEach((p) => { if (c.opts[p.k] && redraw) renderIso(p.svg, { ...st, opt: p.k, rot: 180 }, c, { zoom: 2.2, bare: true }); /** @type {Element} */ (p.svg.parentNode).setAttribute('aria-pressed', String(st.opt === p.k)); });
    el.querySelectorAll('input[name=cmp-opt]').forEach((r) => { const x = /** @type {HTMLInputElement} */ (r); x.checked = x.value === st.opt; });
    const a = c.opts.A, b = c.opts.B, cs = ks.filter((k) => k !== 'A' && k !== 'B'); // cs: ['C'] or []
    const cell = (/** @type {string} */ o, /** @type {number} */ v, /** @type {number} */ mx, /** @type {string} */ u, /** @type {any} */ opt) => h('td', {}, h('b', {}, num(v), u ? h('small', {}, ' ' + unit(u, opt)) : null), h('i', { class: 'bar bar-' + o, style: `width:${mx ? Math.max(4, 100 * v / mx) : 0}%` }));
    tbl.replaceChildren(h('table', { class: 'cmp' }, h('caption', { class: 'sr' }, t('cmp.cap')),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('cmp.measure')), h('th', { scope: 'col', class: 'colA' }, h('span', { class: 'sw', style: 'background:var(--scene-design-a)' }), t('cmp.opt', { k: 'A' })), h('th', { scope: 'col', class: 'colB' }, h('span', { class: 'sw', style: 'background:var(--scene-design-b)' }), t('cmp.opt', { k: 'B' })), cs.map(() => h('th', { scope: 'col', class: 'colC' }, h('span', { class: 'sw', style: 'background:var(--scene-design-c)' }), t('cmp.opt', { k: 'C' }))), h('th', { scope: 'col' }, t('cmp.diff')))),
      h('tbody', {}, ROWS.map(([id, u, f]) => { const va = f(a), vb = f(b), mx = Math.max(...ks.map((k) => f(c.opts[k])));
        return h('tr', {}, h('th', { scope: 'row' }, t('cmp.' + id), has('cmp.' + id + '.t') ? h('small', {}, t('cmp.' + id + '.t')) : null), cell('A', va, mx, u, a), cell('B', vb, mx, u, b), cs.map((k) => cell(k, f(c.opts[k]), mx, u, c.opts[k])), h('td', { class: 'diff' }, sign(va - vb))); }))),
      c.zone?.useChecked === false ? h('p', { class: 'inline-warn' }, t('f23.zone.preview')) : '');
    says.replaceChildren(meaning(c));
  };
}
