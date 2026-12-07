// @ts-check
// FEAT-28: the program editor (spaces and amenities). A checklist of typical spaces, a settings panel for each chosen space, and a form for custom spaces.
// The store holds `program` (Program | null). null means the typical brief of the building type. Only valid values reach the store.
import { h, icon, tagChip, fmt, announce } from '../dom.js';
import { t, getLang } from '../i18n.js';
import { CATALOGUE, GROUPS } from '../../engine/program/catalog.js';
import { askedGot } from './findings.js';
import { MAX_SPACES, buildSpace, effective, validate, normalise, addCustom, switchType, parseFloors, formatFloors } from '../../engine/program/program.js';

/** @typedef {import('../../engine/p3.d.ts').SpaceReq} SpaceReq */
const SHAPES = ['any', 'rect', 'square', 'long'];
const nameOf = (/** @type {SpaceReq} */ s) => (s.custom ? s.name : t(s.name));
const numv = (/** @type {string} */ v) => (v.trim() === '' ? NaN : +v);
const floorsText = (/** @type {SpaceReq} */ s) => (s.floors.mode === 'all' ? t('f28.fl.all') : s.floors.mode === 'one' ? t('f28.fl.n', { l: formatFloors(s.floors.list) || '?' }) : t('f28.fl.s', { l: formatFloors(s.floors.list) }));
const setVal = (/** @type {any} */ i, /** @type {any} */ v) => { const x = v == null || (typeof v === 'number' && Number.isNaN(v)) ? '' : String(v); if (document.activeElement !== i && i.value !== x) i.value = x; };

/** Radio group drawn as a segmented control. @param {string} name @param {string} legend @param {string[][]} opts @param {(v: string) => void} on */
function seg(name, legend, opts, on) {
  const ins = opts.map(([v]) => h('input', { type: 'radio', name, value: v, onchange: () => on(v) }));
  return { el: h('fieldset', { class: 'seg' }, h('legend', {}, legend), h('div', {}, opts.map(([, tx], i) => h('label', {}, ins[i], h('span', {}, tx))))), set: (/** @type {string} */ v) => ins.forEach((i) => { i.checked = i.value === v; }) };
}

/** Settings of one space. edit(patch, errorFields) is given by the host; sync(space, errors) redraws values and messages and returns a one-line summary.
 * @param {string} pre id prefix @param {boolean} custom @param {{ id: string, label: string }[]} others
 * @param {(patch: Partial<SpaceReq>, fields: string[]) => void} edit @param {() => number} floors */
export function editor(pre, custom, others, edit, floors) {
  /** @type {Record<string, HTMLElement>} */ const errs = {};
  const err = (/** @type {string} */ k) => (errs[k] = h('p', { class: 'pg-err', id: pre + k + '-e', role: 'alert' }));
  const use = (/** @type {string} */ k, /** @type {any} */ c) => { c.id = pre + k; c.setAttribute('aria-describedby', pre + k + '-e'); return c; };
  const field = (/** @type {string} */ k, /** @type {string} */ label, /** @type {HTMLElement} */ c, /** @type {string} */ hint = '') => h('div', { class: 'field' }, h('label', { for: pre + k }, label), use(k, c), hint ? h('p', { class: 'hint' }, hint) : null, err(k));
  /** @type {any} */ let S = null; const cur = () => /** @type {SpaceReq} */ (S);
  const name = use('name', h('input', { type: 'text', maxlength: 60, oninput: (/** @type {any} */ e) => edit({ name: e.target.value }, ['name']) }));
  const qty = use('qty', h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 200, step: 1, oninput: (/** @type {any} */ e) => edit({ qty: numv(e.target.value) }, ['qty']) }));
  const area = use('areaM2', h('input', { type: 'number', inputmode: 'decimal', min: 2, max: 5000, step: 'any', oninput: (/** @type {any} */ e) => edit({ areaM2: numv(e.target.value) }, ['areaM2']) }));
  const dimsEdit = () => { const w = numv(w_.value), d = numv(d_.value); edit({ w, d, areaM2: w * d }, ['w', 'd', 'areaM2']); };
  const w_ = use('w', h('input', { type: 'number', inputmode: 'decimal', min: 1, max: 200, step: 'any', oninput: dimsEdit }));
  const d_ = use('d', h('input', { type: 'number', inputmode: 'decimal', min: 1, max: 200, step: 'any', oninput: dimsEdit }));
  const size = seg(pre + 'sz', t('f28.f.size'), [['area', t('f28.size.area')], ['dims', t('f28.size.dims')]], (v) => {
    if (v === 'area') edit({ w: undefined, d: undefined }, ['w']);
    else { const a = cur().areaM2, w = Math.max(1, Math.round(Math.sqrt(Number.isFinite(a) ? a : 20))); edit({ w, d: Math.max(1, Math.round((Number.isFinite(a) ? a : 20) / w)) }, ['w', 'd', 'areaM2']); }
  });
  const shape = use('shape', h('select', { onchange: (/** @type {any} */ e) => edit({ shape: e.target.value }, ['shape']) }, SHAPES.map((v) => h('option', { value: v }, t('f28.shape.' + v)))));
  const fmode = seg(pre + 'fm', t('f28.f.floors'), [['one', t('f28.fl.one')], ['some', t('f28.fl.some')], ['all', t('f28.fl.all')]], (v) => {
    const l = cur().floors.list; edit({ floors: { mode: /** @type {any} */ (v), list: v === 'one' ? [l[0] ?? 0] : v === 'some' ? (l.length ? l : [0]) : l } }, ['floors']);
  });
  const f1 = use('fl1', h('input', { type: 'text', autocomplete: 'off', oninput: (/** @type {any} */ e) => { const l = parseFloors(e.target.value); edit({ floors: { mode: 'one', list: l && l.length === 1 ? l : [] } }, ['floors']); } }));
  const fs = use('fls', h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', oninput: (/** @type {any} */ e) => edit({ floors: { mode: 'some', list: parseFloors(e.target.value) ?? [] } }, ['floors']) }));
  const f1F = h('div', { class: 'field' }, h('label', { for: pre + 'fl1' }, t('f28.f.fl1')), f1, err('fl1')), fsF = h('div', { class: 'field' }, h('label', { for: pre + 'fls' }, t('f28.f.fls')), fs, err('fls'));
  const adjIn = others.map((o) => h('input', { type: 'checkbox', value: o.id, onchange: () => edit({ adjacent: adjIn.filter((x) => x.checked).map((x) => x.value) }, ['adjacent']) }));
  const adjSum = h('summary', {}), adj = h('details', { class: 'pg-adj' }, adjSum, others.map((o, i) => h('label', { class: 'pg-chk' }, adjIn[i], o.label)), err('adjacent'));
  const chk = (/** @type {'daylight'|'frontage'} */ k, /** @type {string} */ tx) => { const i = h('input', { type: 'checkbox', id: pre + k, onchange: () => edit({ [k]: i.checked }, [k]) }); return { i, el: h('label', { class: 'pg-chk', for: pre + k }, i, tx) }; };
  const day = chk('daylight', t('f28.f.day')), front = chk('frontage', t('f28.f.front'));
  const areaF = field('areaM2', t('f28.f.area'), area), dimsF = h('div', {}, h('div', { class: 'pg-grid' }, field('w', t('f28.f.w'), w_), field('d', t('f28.f.d'), d_)));
  const wdErr = err('wd');
  const body = h('div', { class: 'pg-body' }, custom ? field('name', t('f28.f.name'), name) : null,
    h('div', { class: 'field' }, h('label', { for: pre + 'qty' }, t('f28.f.qty')), qty, h('p', { class: 'hint' }, t('f28.f.qty.h')), err('qty')),
    size.el, areaF, dimsF, wdErr, h('div', { class: 'field' }, h('label', { for: pre + 'shape' }, t('f28.f.shape')), shape, err('shape')),
    fmode.el, f1F, fsF, h('div', { class: 'field' }, h('b', {}, t('f28.f.adj')), adj), day.el, front.el);
  return {
    body,
    /** @param {SpaceReq} sp @param {{ field: string, code: string }[]} list */
    sync(sp, list) {
      S = sp; const dims = sp.w !== undefined || sp.d !== undefined;
      setVal(name, sp.name); setVal(qty, sp.qty); setVal(area, sp.areaM2); setVal(w_, sp.w); setVal(d_, sp.d); setVal(shape, sp.shape); setVal(f1, formatFloors(sp.floors.list.slice(0, 1))); setVal(fs, formatFloors(sp.floors.list));
      size.set(dims ? 'dims' : 'area'); fmode.set(sp.floors.mode); areaF.hidden = dims; dimsF.hidden = !dims; f1F.hidden = sp.floors.mode !== 'one'; fsF.hidden = sp.floors.mode !== 'some';
      adjIn.forEach((i) => { i.checked = sp.adjacent.includes(i.value); }); day.i.checked = sp.daylight; front.i.checked = sp.frontage;
      adjSum.textContent = sp.adjacent.length ? t('f28.f.adj') + ': ' + t('f28.adj.n', { n: sp.adjacent.length }) : t('f28.f.adj') + ': ' + t('f28.adj.none');
      /** @type {Record<string, string>} */ const E = {};
      for (const e of list) E[e.field === 'w' || e.field === 'd' || (e.field === 'areaM2' && dims) ? 'wd' : e.field === 'floors' ? (sp.floors.mode === 'some' ? 'fls' : 'fl1') : e.field] = e.code;
      for (const k in errs) { const c = E[k]; errs[k].textContent = c ? t('f28.err.' + c, { max: floors() }) : ''; }
      const link = { name, qty, areaM2: area, fl1: f1, fls: fs };
      for (const k in link) /** @type {HTMLElement} */ (/** @type {any} */ (link)[k]).setAttribute('aria-invalid', E[k] ? 'true' : 'false');
      w_.setAttribute('aria-invalid', E.wd ? 'true' : 'false'); d_.setAttribute('aria-invalid', E.wd ? 'true' : 'false');
      return t('f28.sum', { q: Number.isFinite(sp.qty) ? sp.qty : '?', a: Number.isFinite(sp.areaM2) ? fmt(sp.areaM2) : '?', f: floorsText(sp) });
    },
  };
}

/** @param {HTMLElement} el @param {import('../app.js').Ctx} ctx */
export function mount(el, ctx) {
  const store = /** @type {any} */ (ctx.store);
  const S0 = () => store.get(), fl = () => S0().intent.floors;
  const eff = () => S0().program ?? (S0().result?.ok && S0().result.program?.type === S0().intent.type ? S0().result.program : effective(null, S0().intent.type, fl())); // with no list of their own, the user sees the spaces the plan really holds
  /** @type {Map<string, string>} */ const local = new Map(); // "id|field" -> code (a typed value that was refused)
  /** @type {Map<string, { sync: Function, sum: HTMLElement, title: HTMLElement|null, st: HTMLElement }>} */ let rows = new Map();
  /** @type {Set<string>} */ const open = new Set();
  let vm = /** @type {any} */ (null), key = '', draftEd = /** @type {any} */ (null), draft = /** @type {any} */ (null), draftErr = /** @type {{ field: string, code: string }[]} */ ([]);
  const fresh = () => ({ id: 'custom-new', name: '', custom: true, qty: 1, areaM2: 20, shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: [], daylight: false, frontage: false });

  const edit = (/** @type {string} */ id, /** @type {Partial<SpaceReq>} */ patch, /** @type {string[]} */ fields) => {
    const p = eff(), cand = normalise({ ...p, spaces: p.spaces.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    const errs = validate(cand, { floors: 45 }).filter((e) => e.id === id && fields.includes(e.field));
    for (const f of ['name', 'qty', 'areaM2', 'w', 'd', 'shape', 'floors', 'adjacent']) local.delete(id + '|' + f);
    errs.forEach((e) => local.set(id + '|' + e.field, e.code));
    if (errs.length) refresh(); else store.set({ program: cand });
  };
  const toggle = (/** @type {import('../../engine/program/catalog.js').CatEntry} */ c, /** @type {boolean} */ on) => {
    const p = eff();
    store.set({ program: normalise({ ...p, spaces: on ? [...p.spaces, buildSpace(c, fl())] : p.spaces.filter((s) => s.id !== c.id) }) });
  };

  const title = h('h3', {}, t('f28.title'));
  const banner = h('div', { class: 'pg-banner', role: 'status' }), list = h('ul', { class: 'pg-list' }), count = h('span', { class: 'hint', role: 'status' });
  const reset = h('button', { type: 'button', class: 'btn sm', onclick: () => { store.set({ program: null }); announce(t('f28.reset')); } }, t('f28.reset'));
  const addBox = h('details', { class: 'pg-add' });
  el.append(title, h('p', { class: 'hint' }, t('f28.sub'), ' ', tagChip('A')), banner, h('div', { class: 'pg-top' }, count, reset), list, addBox);

  function build() {
    const p = eff(), others = (/** @type {string} */ id) => p.spaces.filter((s) => s.id !== id).map((s) => ({ id: s.id, label: nameOf(s) }));
    const a = document.activeElement, aid = a?.id, ss = a instanceof HTMLInputElement && a.type === 'text' ? [a.selectionStart, a.selectionEnd] : null;
    rows = new Map(); list.replaceChildren();
    const row = (/** @type {SpaceReq} */ sp, /** @type {HTMLElement} */ head, /** @type {boolean} */ custom) => {
      const ed = editor('pg-' + sp.id + '-', custom, others(sp.id), (patch, f) => edit(sp.id, patch, f), () => 45), sum = h('summary', {});
      const d = h('details', { class: 'pg-sp', ontoggle: () => { if (d.open) open.add(sp.id); else open.delete(sp.id); } }, sum, ed.body); d.open = open.has(sp.id);
      const st = h('span', { class: 'pg-state' }); head.append(st);
      rows.set(sp.id, { sync: ed.sync, sum, title: custom ? head.querySelector('b') : null, st });
      return h('li', { class: 'pg-item' }, head, d);
    };
    for (const g of GROUPS) {
      const cs = CATALOGUE[p.type].filter((x) => x.group === g); if (!cs.length) continue;
      list.append(h('li', { class: 'pg-group' }, h('h4', {}, t('gl.group.' + g))));
      for (const c of cs) {
      const sp = p.spaces.find((s) => s.id === c.id && !s.custom);
      const cb = h('input', { type: 'checkbox', id: 'pg-' + c.id + '-on', checked: !!sp, disabled: !sp && p.spaces.length >= MAX_SPACES, onchange: () => toggle(c, cb.checked) });
      const head = h('div', { class: 'pg-row' }, h('label', { for: cb.id }, cb, h('span', {}, t(c.key), c.need ? h('small', { class: 'pg-need' }, t('g.need')) : null)));
      list.append(sp ? row(sp, head, false) : h('li', { class: 'pg-item' }, head));
      }
    }
    const mine = p.spaces.filter((s) => s.custom);
    if (mine.length) list.append(h('li', {}, h('h4', {}, t('f28.custom.h'))));
    for (const sp of mine) {
      const head = h('div', { class: 'pg-row' }, h('label', {}, h('b', {}, nameOf(sp) || '…')), h('button', { type: 'button', class: 'btn sm ghost', 'aria-label': t('f28.remove.n', { name: nameOf(sp) }), onclick: () => store.set({ program: normalise({ ...p, spaces: p.spaces.filter((s) => s.id !== sp.id) }) }) }, icon('trash', 16), t('f28.remove')));
      list.append(row(sp, head, true));
    }
    // the form for a new custom space
    draft = draft ?? fresh();
    const dEdit = (/** @type {Partial<SpaceReq>} */ patch, /** @type {string[]} */ fields) => {
      const cand = { ...draft, ...patch }, n = normalise({ ...p, spaces: [...p.spaces, cand] });
      draft = n.spaces[n.spaces.length - 1]; draftErr = validate(n, { floors: 45 }).filter((e) => e.id === 'custom-new' && (fields.includes(e.field) || fields.includes('*'))); drawDraft();
    };
    draftEd = editor('pg-new-', true, others('custom-new'), dEdit, () => 45);
    const addBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => {
      const n = normalise({ ...eff(), spaces: [...eff().spaces, draft] }), er = validate(n, { floors: 45 }).filter((e) => e.id === 'custom-new');
      if (er.length || eff().spaces.length >= MAX_SPACES) { draftErr = er.length ? er : [{ field: 'name', code: 'count' }]; drawDraft(); return; }
      const nm = draft.name; store.set({ program: addCustom(eff(), draft) }); draft = null; draftErr = []; announce(t('f28.added', { name: nm }));
    } }, t('f28.add.btn'));
    addBox.replaceChildren(h('summary', {}, t('f28.add')), draftEd.body, addBtn); drawDraft();
    if (aid) { const n = document.getElementById(aid); if (n && n !== document.activeElement) { n.focus(); if (ss && n instanceof HTMLInputElement) try { n.setSelectionRange(ss[0], ss[1]); } catch { /* not a text input */ } } }
  }
  const drawDraft = () => draftEd?.sync(draft, draftErr);

  function refresh() {
    const st = S0(), p = eff(), all = validate(p, { floors: 45 }), got = askedGot(vm?.opts?.[vm.best], st.result?.ok ? st.result.program : null);
    for (const sp of p.spaces) {
      const r = rows.get(sp.id); if (!r) continue;
      const mine = all.filter((e) => e.id === sp.id).map((e) => ({ field: e.field, code: e.code }));
      for (const [k, code] of local) if (k.startsWith(sp.id + '|')) mine.push({ field: k.slice(sp.id.length + 1), code });
      r.sum.textContent = /** @type {string} */ (r.sync(sp, mine));
      if (r.title) r.title.textContent = nameOf(sp) || '…';
      const g = got.find((x) => x.id === sp.id); // FEAT-35: say at once whether the space is in the plan
      r.st.className = 'pg-state' + (g ? (g.got >= g.asked ? ' ok' : ' bad') : ''); r.st.textContent = g ? (g.got >= g.asked ? t('g.in') : g.got ? t('g.part', { a: g.got, b: g.asked }) : t('g.out')) : '';
    }
    count.textContent = t('f28.count', { n: p.spaces.length, max: MAX_SPACES });
    reset.disabled = !st.program;
    const mis = st.program && st.program.type !== st.intent.type;
    banner.hidden = !mis; banner.replaceChildren();
    if (mis) banner.append(h('p', {}, t('f28.banner', { type: t('i.type.' + st.intent.type) })), h('div', {},
      h('button', { type: 'button', class: 'btn sm primary', onclick: () => store.set({ program: switchType(/** @type {any} */ (st.program), st.intent.type, fl()) }) }, t('f28.banner.use')),
      h('button', { type: 'button', class: 'btn sm', onclick: () => store.set({ program: { .../** @type {any} */ (st.program), type: st.intent.type } }) }, t('f28.banner.keep'))));
  }

  return (/** @type {any} */ _st, /** @type {any} */ c) => {
    vm = c;
    const p = eff(), k = JSON.stringify([getLang(), p.type, p.spaces.map((s) => [s.id, s.custom ? s.name : ''])]);
    if (k !== key) { key = k; title.textContent = t('f28.title'); build(); }
    refresh();
  };
}
