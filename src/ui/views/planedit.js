// @ts-check
// FEAT-30/36: edit the floor plan. Pure helpers first (tested without a DOM), then the controls on the plan canvas.
// State: st.edits = { [design]: { [floor]: Edit[] } } and st.planEdit = { sel }. Every edit goes through the layout engine (applyEdits).
import { h, announce, fmt } from '../dom.js';
import { t } from '../i18n.js';
import { applyEdits, mergeable, pairOf } from '../../engine/layout/edits.js';
import { unitsIn } from '../../engine/layout/index.js';
import { CATALOGUE, GROUPS } from '../../engine/program/catalog.js';
import { planCtx, floorName, roomName, zoomPlan } from '../render/plan2d.js';

/** @typedef {import('../../engine/p3.d.ts').Edit} Edit */
/** @typedef {import('../../engine/p3.d.ts').Room} Room */
/** @typedef {import('../../engine/p3.d.ts').FloorLayout} FloorLayout */
const STEP = 0.5; // metres per wall click
/** The kinds of home, room, office or shop a room can become. */
export const UNIT_KINDS = /** @type {Record<string, string[]>} */ ({ condo: ['studio', 'one', 'two'], mixed: ['studio', 'one', 'two', 'shop'], office: ['suite', 'shop'], hotel: ['room', 'ksuite', 'shop'], retail: ['shop'] });

/**
 * Try one edit on the plan as it is now. A rejected edit changes nothing.
 * Two moves of one wall become one edit, so a few clicks do not fill the undo list.
 * @param {FloorLayout} L the plan with the edits `cur` @param {any} plate @param {any[]} specs @param {Edit[]} cur @param {Edit} e
 * @returns {{ ok: true, edits: Edit[], L: FloorLayout } | { ok: false, key: string }}
 */
export function tryEdit(L, plate, specs, cur, e) {
  const n = applyEdits(L, plate, [e], specs);
  if (n.rejected) return { ok: false, key: 'pe.err.' + n.rejected[0].code };
  const p = cur[cur.length - 1];
  if (p && p.op === 'wall' && e.op === 'wall' && p.id === e.id && p.with === e.with) { const by = p.by + e.by; return { ok: true, edits: Math.abs(by) < 0.01 ? cur.slice(0, -1) : [...cur.slice(0, -1), { ...p, by }], L: n }; }
  return { ok: true, edits: [...cur, e], L: n };
}
/** Undo takes the last edit off the list and keeps it for redo. @param {Edit[]} cur @param {Edit[]} redo */
export const undo = (cur, redo) => (cur.length ? { edits: cur.slice(0, -1), redo: [...redo, cur[cur.length - 1]] } : { edits: cur, redo });
/** @param {Edit[]} cur @param {Edit[]} redo */
export const redoOne = (cur, redo) => (redo.length ? { edits: [...cur, redo[redo.length - 1]], redo: redo.slice(0, -1) } : { edits: cur, redo });
/** How far a drag from p to q (local metres) moves the wall: + makes `r` larger. @param {Room} r @param {Room} o @param {number[]} p @param {number[]} q */
export function dragWall(r, o, p, q) {
  const pr = pairOf(r, o); if (!pr || !r.fr) return 0;
  const along = (q[0] - p[0]) * r.fr[2] + (q[1] - p[1]) * r.fr[3];
  return Math.round((pr[0] === r ? along : -along) * 4) / 4;
}
/** The value of the "use this room as" list for a room. @param {Room} r */
export const useValue = (r) => (r.name ? 'own' : r.kind === 'unit' || r.kind === 'space' ? r.kind + ':' + r.ref : r.kind);

/** Mount the edit controls. Returns the element for the canvas and a sync function to call after every plan render.
 * @param {{ get(): any, set(p: any): void }} S @param {SVGElement} svg @param {(preview?: Edit) => void} redraw draw the plan again (with one more edit on trial) */
export function mountPlanEdit(S, svg, redraw) {
  /** @type {Map<string, Edit[]>} */ const redo = new Map();
  let msg = '', own = false;
  const key = () => { const c = planCtx(); return c ? c.design + '|' + c.floor : ''; };
  const selId = () => S.get().planEdit?.sel ?? null;
  const pickRoom = (/** @type {string|null} */ id) => { own = false; msg = ''; S.set({ planEdit: { sel: id } }); };
  const say = (/** @type {string} */ m) => { msg = m; status.textContent = m; if (m) announce(m); };
  const sel = () => { const c = planCtx(), id = selId(); return c && id ? c.L.rooms.find((r) => r.id === id) ?? null : null; };
  const putEdits = (/** @type {Edit[]} */ list) => { const c = planCtx(); if (!c) return; const all = S.get().edits || {}, d = { ...(all[c.design] || {}) }; if (list.length) d[c.floor] = list; else delete d[c.floor]; S.set({ edits: { ...all, [c.design]: d } }); };
  /** Run one edit through the engine; say why when it is rejected. @param {Edit} e @param {FloorLayout} [L] */
  const commit = (e, L) => {
    const c = planCtx(); if (!c) return false;
    const r = tryEdit(L ?? c.L, c.plate, c.specs, c.edits, e);
    if (!r.ok) { say(t(r.key)); return false; }
    redo.set(key(), []); own = false; say(''); putEdits(r.edits); return true;
  };
  function doUndo() { const c = planCtx(); if (!c) return; const r = undo(c.edits, redo.get(key()) || []); redo.set(key(), r.redo); say(''); putEdits(r.edits); }
  function doRedo() { const c = planCtx(); if (!c) return; const r = redoOne(c.edits, redo.get(key()) || []); redo.set(key(), r.redo); say(''); putEdits(r.edits); }
  const zoomBy = (/** @type {number} */ f, dx = 0, dy = 0) => { zoomPlan(svg, f, dx, dy); redraw(); };

  /* the panel */
  const btn = (/** @type {string} */ k, /** @type {() => void} */ fn, cls = 'btn sm') => h('button', { type: 'button', class: cls, onclick: fn }, t(k));
  const status = h('p', { class: 'pe-status', role: 'status' }), head = h('div', { class: 'pe-head' }), totals = h('ul', { class: 'pe-tot' }), room = h('div', { class: 'pe-room' });
  const pick = h('select', { 'aria-label': t('pe.room'), onchange: (/** @type {any} */ ev) => pickRoom(ev.target.value || null) });
  const bUndo = btn('pe.undo', doUndo), bRedo = btn('pe.redo', doRedo), bReset = btn('pe.reset', () => { redo.set(key(), []); pickRoom(null); putEdits([]); });
  const panel = h('div', { class: 'pe-panel' }, head, h('label', {}, t('pe.room'), pick), room, totals, h('div', { class: 'pe-row' }, bUndo, bRedo, bReset), status);
  const z = (/** @type {string} */ txt, /** @type {string} */ k, /** @type {() => void} */ fn) => h('button', { type: 'button', class: 'btn sm', 'aria-label': t(k), title: t(k), onclick: fn }, txt);
  const zoomBar = h('div', { class: 'pe-zoom', role: 'group', 'aria-label': t('pe.zoom') }, z('+', 'pe.zin', () => zoomBy(1.5)), z('−', 'pe.zout', () => zoomBy(1 / 1.5)), z('⤢', 'pe.zfit', () => zoomBy(0)));
  const el = h('div', { class: 'planedit', role: 'group', 'aria-label': t('pe.title') }, panel, zoomBar);
  el.hidden = true;

  /** The controls of the picked room. @param {any} c @param {Room} r @param {string} type */
  function roomControls(c, r, type) {
    if (['core', 'corridor'].includes(r.kind)) return [h('p', { class: 'pe-hint' }, t(r.kind === 'core' ? 'pe.fixed.core' : 'pe.fixed.corr'))];
    const g = (/** @type {string} */ label, /** @type {any[]} */ os) => h('optgroup', { label }, os), opt = (/** @type {string} */ v, /** @type {string} */ x) => h('option', { value: v }, x);
    const cat = CATALOGUE[/** @type {'condo'} */ (type)] ?? [], cur = useValue(r), mine = c.specs.filter((/** @type {any} */ s) => s.custom);
    const use = h('select', { 'aria-label': t('pe.use'), onchange: (/** @type {any} */ ev) => {
      const v = ev.target.value, [k, ref] = v.split(':');
      if (v === 'own') { own = true; draw(); /** @type {HTMLElement|null} */ (room.querySelector('input'))?.focus(); return; }
      commit({ op: 'use', id: r.id, kind: k, ...(ref ? { ref } : {}) });
    } }, g(t('layout.w.' + type), UNIT_KINDS[type].map((k) => opt('unit:' + k, t('unit.' + k)))),
      ...GROUPS.map((x) => { const l = cat.filter((e) => e.group === x); return l.length ? g(t('gl.group.' + x), l.map((e) => opt('space:' + e.id, t(e.key)))) : null; }),
      mine.length ? g(t('pe.mine'), mine.map((/** @type {any} */ s) => opt('space:' + s.id, s.name))) : null,
      g(t('pe.other'), [opt('service', t('f36.store')), opt('free', t('f36.free')), opt('own', t('pe.own'))]));
    if (![...use.options].some((o) => o.value === cur)) use.prepend(opt(cur, roomName(r, c.names)));
    use.value = own ? 'own' : cur;
    const name = h('input', { type: 'text', maxlength: '40', value: r.name ?? '', placeholder: t('pe.own.ph'), 'aria-label': t('pe.own.ph') });
    const saveName = () => { const v = name.value.trim(); if (v) commit({ op: 'use', id: r.id, kind: 'space', ref: 'own', name: v }); };
    const lab = (/** @type {Room} */ o) => `${roomName(o, c.names)} · ${Math.round(o.area)} m²`;
    /** Pick another room, then one button. */
    const withPick = (/** @type {string} */ k, /** @type {Room[]} */ list, /** @type {(o: Room) => void} */ fn) => {
      if (!list.length) return null;
      const s = h('select', { 'aria-label': t(k) }, list.map((o) => opt(o.id, lab(o))));
      return h('div', { class: 'pe-row' }, h('label', { class: 'grow' }, t(k), s), h('button', { type: 'button', class: 'btn sm', onclick: () => { const o = list.find((x) => x.id === s.value); if (o) fn(o); } }, t(k + '.b')));
    };
    const live = c.L.rooms.filter((/** @type {Room} */ o) => o.id !== r.id && !['core', 'corridor'].includes(o.kind));
    const small = (/** @type {string} */ k, /** @type {string} */ txt, /** @type {Room} */ o, /** @type {number} */ by) => h('button', { type: 'button', class: 'btn sm', 'aria-label': t(k), title: t(k), onclick: () => commit({ op: 'wall', id: r.id, with: o.id, by }) }, txt);
    return [h('label', {}, t('pe.use'), use),
      own || r.name ? h('div', { class: 'pe-row' }, name, h('button', { type: 'button', class: 'btn sm', onclick: saveName }, t('pe.save'))) : null,
      ...live.filter((/** @type {Room} */ o) => pairOf(r, o)).map((/** @type {Room} */ o) => h('div', { class: 'pe-row pe-wall' }, h('span', { class: 'grow' }, t('pe.wall', { name: roomName(o, c.names) })), small('pe.smaller', '−', o, -STEP), small('pe.larger', '+', o, STEP))),
      h('div', { class: 'pe-row' }, btn('pe.split', () => commit({ op: 'split', id: r.id }))),
      withPick('pe.join', mergeable(c.L.rooms, r), (o) => commit({ op: 'merge', id: r.id, with: o.id })),
      withPick('pe.swap', live.filter((/** @type {Room} */ o) => useValue(o) !== cur), (o) => commit({ op: 'swap', id: r.id, with: o.id }))];
  }

  /* pointer and keyboard on the plan: click = pick, round handle = move a wall, drag = move the view, wheel = zoom */
  const at = (/** @type {PointerEvent} */ ev) => { const m = /** @type {SVGGraphicsElement} */ (svg).getScreenCTM(); if (!m) return [0, 0]; const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse()); return [p.x, p.y]; };
  /** @type {null | { wall: string|null, room: string|null, x: number, y: number, p: number[], L: FloorLayout, last: Edit|null, moved: boolean }} */ let drag = null;
  svg.addEventListener('pointerdown', (/** @type {any} */ ev) => {
    const c = planCtx(); if (!c || ev.button) return;
    const tg = /** @type {Element} */ (ev.target), id = (/** @type {string} */ k) => tg.closest?.(`[data-${k}]`)?.getAttribute('data-' + k) ?? null, wall = id('wall');
    drag = { wall, room: id('room'), x: ev.clientX, y: ev.clientY, p: c.toLocal(at(ev)), L: c.L, last: null, moved: false };
    if (wall) svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener('pointermove', (/** @type {any} */ ev) => {
    const c = planCtx(), d = drag; if (!d || !c) return;
    const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
    if (!d.moved) { if (Math.hypot(dx, dy) < 5) return; d.moved = true; svg.setPointerCapture(ev.pointerId); }
    if (d.wall) {
      const r = d.L.rooms.find((x) => x.id === selId()), o = d.L.rooms.find((x) => x.id === d.wall); if (!r || !o) return;
      const e = /** @type {Edit} */ ({ op: 'wall', id: r.id, with: o.id, by: dragWall(r, o, d.p, c.toLocal(at(ev))) });
      if (!applyEdits(d.L, c.plate, [e], c.specs).rejected) { d.last = e; redraw(e); }
    } else { zoomPlan(svg, 1, -dx / (svg.clientWidth || 1), -dy / (svg.clientHeight || 1)); d.x = ev.clientX; d.y = ev.clientY; }
  });
  svg.addEventListener('pointerup', () => {
    const d = drag; drag = null; if (!d) return;
    if (d.wall) { if (!(d.last?.op === 'wall' && d.last.by) || !commit(d.last, d.L)) redraw(); } else if (!d.moved) pickRoom(d.room && d.room !== selId() ? d.room : null);
  });
  svg.addEventListener('pointercancel', () => { const d = drag; drag = null; if (d?.wall) redraw(); });
  svg.addEventListener('wheel', (/** @type {any} */ ev) => {
    if (!planCtx()) return;
    ev.preventDefault(); const f = ev.deltaY < 0 ? 1.2 : 1 / 1.2, b = svg.getBoundingClientRect();
    zoomBy(f, ((ev.clientX - b.left) / b.width - 0.5) * (f - 1), ((ev.clientY - b.top) / b.height - 0.5) * (f - 1));
  }, { passive: false });
  svg.setAttribute('tabindex', '0');
  svg.addEventListener('keydown', (/** @type {any} */ k) => {
    const mod = k.ctrlKey || k.metaKey, q = k.key.toLowerCase();
    if (k.key === 'Escape') pickRoom(null); else if (mod && q === 'z') { if (k.shiftKey) doRedo(); else doUndo(); } else if (mod && q === 'y') doRedo();
    else if (mod) return; else if (q === '+' || q === '=') zoomBy(1.5); else if (q === '-') zoomBy(1 / 1.5); else if (q === '0') zoomBy(0); else return;
    k.preventDefault();
  });

  let shown = /** @type {any} */ (null);
  /** Fill the room controls again when the room or the plan changed. */
  function draw() {
    const c = planCtx(); if (!c || !shown) return;
    const r = sel(), rk = (r ? r.id + r.area.toFixed(1) + useValue(r) + (r.name ?? '') + own : '') + pick.dataset.k + key() + shown.intent.type;
    if (room.dataset.k === rk) return;
    room.dataset.k = rk; room.replaceChildren(...(r ? roomControls(c, r, shown.intent.type).filter(Boolean) : [h('p', { class: 'pe-hint' }, t('pe.hint'))]));
  }
  /** Call after every plan render. @param {any} st @param {any} o the design shown */
  function sync(st, o) {
    const c = planCtx(); shown = st;
    el.hidden = st.view !== 'plan' || !c; if (el.hidden || !c) return;
    const rooms = c.L.rooms, k = rooms.map((r) => r.id + r.area.toFixed(1) + r.ref + (r.name ?? '')).join();
    if (pick.dataset.k !== k) { pick.dataset.k = k; pick.replaceChildren(h('option', { value: '' }, t('pe.none')), ...rooms.filter((r) => r.kind !== 'corridor').map((r) => h('option', { value: r.id }, `${roomName(r, c.names)} · ${Math.round(r.area)} m²`))); }
    const r = sel(); pick.value = r && r.kind !== 'corridor' ? r.id : ''; el.classList.toggle('has-room', !!r);
    draw();
    const lv = c.rows[c.idx], hk = key() + lv?.short;
    if (head.dataset.k !== hk) { head.dataset.k = hk; head.replaceChildren(h('b', {}, t('pe.title')), h('span', { class: 'pe-note' }, t(lv && lv.floors > 1 ? 'pe.applies.many' : 'pe.applies', { f: lv?.short ?? floorName(c.floor), n: lv?.floors ?? 1 }))); }
    const un = rooms.filter((x) => x.kind === 'unit').length, all = o?.layout ? unitsIn(o.layout).length : 0, sc = c.L.score, w = t('layout.w.' + st.intent.type);
    totals.replaceChildren(...[un ? t('pe.tot.floor', { w, x: fmt(un) }) : '', all ? t('pe.tot.all', { w, x: fmt(all) }) : '', t('pe.tot.use', { p: fmt(100 * sc.efficiency) }), t('pe.tot.day', { p: fmt(sc.daylitPct) })].filter(Boolean).map((x) => h('li', {}, x)));
    bUndo.disabled = !c.edits.length; bRedo.disabled = !(redo.get(key()) || []).length; bReset.disabled = !c.edits.length;
    status.textContent = msg || (c.L.rejected ? t('pe.stale') : '');
  }
  return { el, sync };
}
