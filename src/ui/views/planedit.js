// @ts-check
// FEAT-30 (part 2): edit the floor plan. Pure helpers first (tested without a DOM), then the controls on the plan canvas.
// State: st.edits = { [design]: { [floor]: Edit[] } } and st.planEdit = { on, sel }. Every edit goes through the layout engine (applyEdits).
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { announce } from '../dom.js';
import { layoutFloor } from '../../engine/layout/index.js';
import { planCtx, floorName } from '../render/plan2d.js';

/** @typedef {import('../../engine/p3.d.ts').Edit} Edit */
/** @typedef {import('../../engine/p3.d.ts').Room} Room */
const STEP = 0.5, MIN = 1; // metres: arrow step, smallest side of a room

/** Text key for an engine reason. @param {string} reason */
export const reasonKey = (reason) => (/overlaps/.test(reason) ? 'pe.err.overlap' : /leaves the plate|empty/.test(reason) ? 'pe.err.out' : /core stays/.test(reason) ? 'pe.err.core' : /too narrow/.test(reason) ? 'pe.err.narrow' : 'pe.err.other');

/**
 * Try one edit on top of the stored edits. A rejected edit changes nothing.
 * The same edit as the last one on the same room (move or resize) is merged into it, so one key press does not fill the undo list.
 * @param {any} opts layout inputs without edits @param {Edit[]} cur @param {Edit} e
 * @returns {{ ok: true, edits: Edit[], L: import('../../engine/p3.d.ts').FloorLayout } | { ok: false, reason: string, key: string }}
 */
export function tryEdit(opts, cur, e) {
  const last = cur[cur.length - 1];
  let base = cur, next = [...cur, e];
  if (last && e.op === 'move' && last.op === 'move' && last.id === e.id) { base = cur.slice(0, -1); next = [...base, { op: 'move', id: e.id, dx: last.dx + e.dx, dy: last.dy + e.dy }]; }
  else if (last && e.op === 'resize' && last.op === 'resize' && last.id === e.id) { base = cur.slice(0, -1); next = [...base, e]; }
  const before = layoutFloor({ ...opts, edits: cur }), L = layoutFloor({ ...opts, edits: next });
  if (!L.ok) return { ok: false, reason: L.reason || '', key: 'pe.err.other' };
  if (L.reason && L.reason !== before.reason) return { ok: false, reason: L.reason, key: reasonKey(L.reason.slice((before.reason || '').length)) };
  return { ok: true, edits: next, L };
}
/** Undo takes the last edit off the list and keeps it for redo. @param {Edit[]} cur @param {Edit[]} redo */
export const undo = (cur, redo) => (cur.length ? { edits: cur.slice(0, -1), redo: [...redo, cur[cur.length - 1]] } : { edits: cur, redo });
/** @param {Edit[]} cur @param {Edit[]} redo */
export const redoOne = (cur, redo) => (redo.length ? { edits: [...cur, redo[redo.length - 1]], redo: redo.slice(0, -1) } : { edits: cur, redo });
const snap = (/** @type {number} */ v) => Math.round(v / STEP) * STEP;
/** New rect after dragging a handle by (dx, dy). Handle names: n s e w ne nw se sw. @param {number[]} r @param {string} hd */
export function dragRect(r, hd, dx, dy) {
  let [x0, y0, x1, y1] = r;
  if (hd.includes('w')) x0 = Math.min(snap(x0 + dx), x1 - MIN); if (hd.includes('e')) x1 = Math.max(snap(x1 + dx), x0 + MIN);
  if (hd.includes('n')) y0 = Math.min(snap(y0 + dy), y1 - MIN); if (hd.includes('s')) y1 = Math.max(snap(y1 + dy), y0 + MIN);
  return /** @type {[number, number, number, number]} */ ([x0, y0, x1, y1]);
}
/** The edit for an arrow key: move by 0.5 m, or with shift resize (right/left = width, down/up = depth). @param {Room} r @param {string} key @param {boolean} shift @returns {Edit|null} */
export function keyEdit(r, key, shift) {
  const d = /** @type {Record<string, [number, number]>} */ ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] })[key];
  if (!d) return null;
  if (!shift) return { op: 'move', id: r.id, dx: d[0] * STEP, dy: d[1] * STEP };
  const [x0, y0, x1, y1] = r.rect, nx = x1 + d[0] * STEP, ny = y1 + d[1] * STEP;
  return nx - x0 < MIN || ny - y0 < MIN ? null : { op: 'resize', id: r.id, rect: [x0, y0, nx, ny] };
}
/** Find a free place for a new room w x d: a grid scan over the plate box, nearest to the plate middle first. Returns a rect or null. @param {any} opts @param {Edit[]} cur @param {number} w @param {number} d */
export function freeSpot(opts, cur, w, d) {
  const L = layoutFloor({ ...opts, edits: cur }), ring = /** @type {number[][]} */ (opts.plate[0][0]);
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  /** @type {[number, number][]} */ const pts = [];
  for (let x = x0; x + w <= x1 + 1e-6; x += 1) for (let y = y0; y + d <= y1 + 1e-6; y += 1) pts.push([x, y]);
  pts.sort((a, b) => Math.hypot(a[0] + w / 2 - cx, a[1] + d / 2 - cy) - Math.hypot(b[0] + w / 2 - cx, b[1] + d / 2 - cy));
  const free = (/** @type {number[]} */ r) => L.rooms.every((o) => o.rect[2] <= r[0] || r[2] <= o.rect[0] || o.rect[3] <= r[1] || r[3] <= o.rect[1]);
  let tries = 0;
  for (const [x, y] of pts) {
    const r = [x, y, x + w, y + d];
    if (!free(r) || tries++ > 12) continue;
    const e = { op: /** @type {'add'} */ ('add'), room: { id: '_probe', kind: /** @type {'space'} */ ('space'), rect: /** @type {[number, number, number, number]} */ (r) } };
    if (tryEdit(opts, cur, e).ok) return /** @type {[number, number, number, number]} */ (r);
  }
  return null;
}
/** A free id for an added room. Programme spaces keep their base id so the adjacency score counts them. @param {Room[]} rooms @param {string} ref */
export function newId(rooms, ref) { let n = 100; while (rooms.some((r) => r.id === `${ref}#${n}`)) n++; return `${ref}#${n}`; }

/** Mount the edit controls. Returns the element for the canvas and a sync function to call after every plan render.
 * @param {{ get(): any, set(p: any): void }} S @param {SVGSVGElement|SVGElement} svg */
export function mountPlanEdit(S, svg) {
  /** @type {Map<string, Edit[]>} */ const redo = new Map();
  let msg = '', drag = /** @type {null|{ id: string, hd: string, p0: [number, number], r0: number[], ghost: SVGElement|null, moved: boolean }} */ (null);
  const key = () => { const c = planCtx(); return c ? c.design + '|' + c.floor : ''; };
  const ui = () => S.get().planEdit || { on: false, sel: null };
  const setUi = (/** @type {any} */ p) => S.set({ planEdit: { ...ui(), ...p } });
  const say = (/** @type {string} */ m) => { msg = m; status.textContent = m; if (m) announce(m); };
  const putEdits = (/** @type {Edit[]} */ list) => { const c = planCtx(); if (!c) return; const all = S.get().edits || {}; const d = { ...(all[c.design] || {}) }; if (list.length) d[c.floor] = list; else delete d[c.floor]; S.set({ edits: { ...all, [c.design]: d } }); };
  /** Run one edit through the engine; show why when it is rejected. @param {Edit} e */
  const commit = (e) => {
    const c = planCtx(); if (!c) return false;
    const r = tryEdit(c.opts, c.edits, e);
    if (!r.ok) { say(t(r.key)); return false; }
    redo.set(key(), []); say(''); putEdits(r.edits); return true;
  };
  const sel = () => { const c = planCtx(), id = ui().sel; return c && id ? c.L.rooms.find((r) => r.id === id) || null : null; };

  // controls
  const status = h('p', { class: 'pe-status', role: 'status' });
  const toggle = h('button', { type: 'button', class: 'btn sm', 'aria-pressed': 'false', onclick: () => { setUi({ on: !ui().on, sel: null }); say(''); } }, t('pe.edit'));
  const pick = h('select', { 'aria-label': t('pe.room'), onchange: (/** @type {Event} */ ev) => setUi({ sel: /** @type {HTMLSelectElement} */ (ev.target).value || null }) });
  const num = (/** @type {string} */ label) => { const i = h('input', { type: 'number', min: '1', step: '0.5', inputmode: 'decimal', 'aria-label': label }); return i; };
  const wIn = num(t('pe.w')), dIn = num(t('pe.d'));
  const setSize = h('button', { type: 'button', class: 'btn sm', onclick: () => { const r = sel(); const w = +wIn.value, d = +dIn.value; if (r && w >= MIN && d >= MIN) commit({ op: 'resize', id: r.id, rect: [r.rect[0], r.rect[1], r.rect[0] + w, r.rect[1] + d] }); } }, t('pe.set'));
  const del = h('button', { type: 'button', class: 'btn sm', onclick: () => { const r = sel(); if (r && commit({ op: 'remove', id: r.id })) setUi({ sel: null }); } }, t('pe.del'));
  const bUndo = h('button', { type: 'button', class: 'btn sm', onclick: () => doUndo() }, t('pe.undo')), bRedo = h('button', { type: 'button', class: 'btn sm', onclick: () => doRedo() }, t('pe.redo'));
  const bReset = h('button', { type: 'button', class: 'btn sm', onclick: () => { redo.set(key(), []); putEdits([]); setUi({ sel: null }); say(''); } }, t('pe.reset'));
  const addPick = h('select', { 'aria-label': t('pe.addFrom') }), cName = h('input', { type: 'text', maxlength: '40', 'aria-label': t('pe.custom'), placeholder: t('pe.custom') }), cArea = num(t('pe.area'));
  cArea.value = '40'; cArea.min = '4';
  const add = h('button', { type: 'button', class: 'btn sm', onclick: () => doAdd() }, t('pe.add'));
  const note = h('p', { class: 'pe-note' });
  const panel = h('div', { class: 'pe-panel' }, h('p', { class: 'pe-hint' }, t('pe.hint')), note,
    h('div', { class: 'pe-row' }, h('label', {}, t('pe.room'), pick), h('label', {}, t('pe.w'), wIn), h('label', {}, t('pe.d'), dIn), setSize, del),
    h('div', { class: 'pe-row' }, bUndo, bRedo, bReset),
    h('div', { class: 'pe-row' }, h('label', {}, t('pe.addFrom'), addPick), h('label', {}, t('pe.custom'), cName), h('label', {}, t('pe.area'), cArea), add), status);
  const el = h('div', { class: 'planedit', role: 'group', 'aria-label': t('pe.edit') }, toggle, panel);
  el.hidden = true;

  function doUndo() { const c = planCtx(); if (!c) return; const r = undo(c.edits, redo.get(key()) || []); redo.set(key(), r.redo); putEdits(r.edits); say(''); }
  function doRedo() { const c = planCtx(); if (!c) return; const r = redoOne(c.edits, redo.get(key()) || []); redo.set(key(), r.redo); putEdits(r.edits); say(''); }
  function doAdd() {
    const c = planCtx(); if (!c) return;
    const v = addPick.value, sp = c.opts.program.spaces.find((/** @type {any} */ x) => x.id === v), name = cName.value.trim();
    const a = sp && !name ? sp.areaM2 : +cArea.value, ref = sp && !name ? sp.id : name || t('pe.custom');
    if (!(a >= 4)) return say(t('pe.err.other'));
    const w = Math.round(Math.sqrt(a * 1.5) * 2) / 2 || 2, d = Math.max(MIN, Math.round(a / w * 2) / 2), spot = freeSpot(c.opts, c.edits, w, d);
    if (!spot) return say(t('pe.err.nospace'));
    const id = sp && !name ? newId(c.L.rooms, ref) : 'add#' + newId(c.L.rooms, 'x').split('#')[1];
    if (commit({ op: 'add', room: { id, kind: 'space', ref, rect: spot } })) setUi({ sel: id });
  }

  // pointer and keyboard on the plan
  const at = (/** @type {PointerEvent} */ ev) => { const m = /** @type {SVGGraphicsElement} */ (svg).getScreenCTM(); if (!m) return /** @type {[number, number]} */ ([0, 0]); const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse()); return /** @type {[number, number]} */ ([p.x, p.y]); };
  svg.addEventListener('pointerdown', (/** @type {any} */ ev) => {
    if (!ui().on) return;
    const c = planCtx(), tg = /** @type {Element} */ (ev.target), hd = tg.closest?.('[data-h]')?.getAttribute('data-h'), rm = tg.closest?.('[data-room]')?.getAttribute('data-room');
    if (!c) return;
    const id = hd ? ui().sel : rm;
    if (!id) { setUi({ sel: null }); return; }
    const r = c.L.rooms.find((x) => x.id === id); if (!r) return;
    drag = { id, hd: hd || 'move', p0: at(ev), r0: r.rect, ghost: null, moved: false };
    /** @type {any} */ (svg).setPointerCapture?.(ev.pointerId);
    if (ui().sel !== id) setUi({ sel: id });
    ev.preventDefault();
  });
  svg.addEventListener('pointermove', (/** @type {any} */ ev) => {
    if (!drag) return;
    const p = at(ev), dx = p[0] - drag.p0[0], dy = p[1] - drag.p0[1];
    if (!drag.moved && Math.hypot(dx, dy) < 0.3) return;
    drag.moved = true;
    const r = drag.hd === 'move' ? [drag.r0[0] + snap(dx), drag.r0[1] + snap(dy), drag.r0[2] + snap(dx), drag.r0[3] + snap(dy)] : dragRect(drag.r0, drag.hd, dx, dy);
    if (!drag.ghost) { drag.ghost = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); drag.ghost.setAttribute('class', 'plan-ghost'); drag.ghost.setAttribute('pointer-events', 'none'); svg.append(drag.ghost); }
    drag.ghost.setAttribute('x', String(r[0])); drag.ghost.setAttribute('y', String(r[1])); drag.ghost.setAttribute('width', String(r[2] - r[0])); drag.ghost.setAttribute('height', String(r[3] - r[1]));
  });
  const end = (/** @type {PointerEvent} */ ev, /** @type {boolean} */ ok) => {
    if (!drag) return;
    const d = drag; drag = null; d.ghost?.remove();
    if (!ok || !d.moved) return;
    const p = at(ev), dx = p[0] - d.p0[0], dy = p[1] - d.p0[1];
    if (d.hd === 'move') commit({ op: 'move', id: d.id, dx: snap(dx), dy: snap(dy) }); else commit({ op: 'resize', id: d.id, rect: dragRect(d.r0, d.hd, dx, dy) });
  };
  svg.addEventListener('pointerup', (/** @type {any} */ ev) => end(ev, true));
  svg.addEventListener('pointercancel', (/** @type {any} */ ev) => end(ev, false));
  svg.addEventListener('keydown', (/** @type {any} */ ev) => {
    if (!ui().on) return;
    const k = /** @type {KeyboardEvent} */ (ev);
    if (k.key === 'Escape') { setUi({ on: false, sel: null }); k.preventDefault(); return; }
    if ((k.ctrlKey || k.metaKey) && k.key.toLowerCase() === 'z') { k.shiftKey ? doRedo() : doUndo(); k.preventDefault(); return; }
    if ((k.ctrlKey || k.metaKey) && k.key.toLowerCase() === 'y') { doRedo(); k.preventDefault(); return; }
    const r = sel(); if (!r) return;
    if (k.key === 'Delete' || k.key === 'Backspace') { if (commit({ op: 'remove', id: r.id })) setUi({ sel: null }); k.preventDefault(); return; }
    const e = keyEdit(r, k.key, k.shiftKey); if (e) { commit(e); k.preventDefault(); }
  });

  /** Call after every plan render. @param {any} st */
  function sync(st) {
    const c = planCtx(), on = !!(st.planEdit && st.planEdit.on), show = st.view === 'plan' && !!c;
    el.hidden = !show; if (!show) return;
    toggle.setAttribute('aria-pressed', String(on)); toggle.textContent = on ? t('pe.done') : t('pe.edit');
    svg.classList.toggle('plan-editing', on); if (on) svg.setAttribute('tabindex', '0');
    panel.hidden = !on; if (!on || !c) return;
    const rooms = c.L.rooms, lab = (/** @type {Room} */ r) => (r.kind === 'unit' ? t('unit.' + r.ref) : r.kind === 'space' ? c.names[r.ref || ''] || r.ref : r.kind === 'corridor' ? t('plan.corr18') : r.kind === 'lobby' ? t('plan.lobby') : r.id === 'core' ? t('plan.core') : t('plan.stair')) + ' · ' + Math.round(r.area) + ' m²';
    const k = rooms.map((r) => r.id + r.area.toFixed(1)).join();
    if (pick.dataset.k !== k) { pick.dataset.k = k; pick.replaceChildren(h('option', { value: '' }, t('pe.none')), ...rooms.map((r) => h('option', { value: r.id }, lab(r)))); }
    const r = sel(); pick.value = r ? r.id : '';
    if (r) { const act = document.activeElement; if (act !== wIn) wIn.value = String(+(r.rect[2] - r.rect[0]).toFixed(1)); if (act !== dIn) dIn.value = String(+(r.rect[3] - r.rect[1]).toFixed(1)); }
    [wIn, dIn, setSize, del].forEach((x) => { /** @type {any} */ (x).disabled = !r; });
    const ak = c.opts.program.spaces.map((/** @type {any} */ x) => x.id).join();
    if (addPick.dataset.k !== ak) { addPick.dataset.k = ak; addPick.replaceChildren(h('option', { value: '' }, '–'), ...c.opts.program.spaces.map((/** @type {any} */ x) => h('option', { value: x.id }, (x.custom ? x.name : t(x.name)) + ' · ' + x.areaM2 + ' m²'))); }
    bUndo.disabled = !c.edits.length; bRedo.disabled = !(redo.get(key()) || []).length; bReset.disabled = !c.edits.length;
    const row = c.rows[c.idx]; note.textContent = t('pe.applies', { f: row ? row.short : floorName(c.floor) });
    status.textContent = msg || (c.L.reason ? t('pe.stale') : '');
  }
  return { el, sync };
}
