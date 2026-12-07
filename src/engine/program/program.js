// @ts-check
// FEAT-28: the brief (a Program): defaults, checks, compact URL form and floor look-up. No legal rules here.
import { CATALOGUE, TYPES, ALL_IDS } from './catalog.js';

/** @typedef {import('../p3.d.ts').Program} Program @typedef {import('../p3.d.ts').SpaceReq} SpaceReq @typedef {import('../p3.d.ts').BuildingTypeId} BuildingTypeId */
export const MAX_SPACES = 40;
const SHAPES = ['any', 'rect', 'square', 'long'], MODES = ['one', 'some', 'all'];
const num = (/** @type {any} */ x) => (x == null || x === '' ? NaN : Number(x));
const opt = (/** @type {any} */ x) => (x == null || x === '' ? undefined : Number(x));
const round1 = (/** @type {number} */ x) => Math.round(x * 10) / 10;

/** A catalogue entry as a space. @param {import('./catalog.js').CatEntry} c @param {number} [floors] @returns {SpaceReq} */
export function buildSpace(c, floors = 24) {
  return { id: c.id, name: c.key, custom: false, qty: c.qty, areaM2: c.areaM2, shape: c.shape, floors: { mode: c.floors.mode, list: c.top ? [Math.max(0, floors - 1)] : [...c.floors.list] },
    adjacent: [...c.adjacent], daylight: c.daylight, frontage: c.frontage };
}

/** Clean one program: right types, sorted floors, adjacency to missing spaces dropped. It does not clamp numbers: validate reports them.
 * @param {any} p @returns {Program} */
export function normalise(p) {
  const type = TYPES.includes(p?.type) ? p.type : 'condo', list = Array.isArray(p?.spaces) ? p.spaces : [];
  const ids = new Set(list.map((/** @type {any} */ s) => String(s?.id ?? '')));
  const spaces = list.map((/** @type {any} */ s) => {
    const w = opt(s?.w), d = opt(s?.d), fl = Array.isArray(s?.floors?.list) ? [...new Set(s.floors.list.filter(Number.isInteger))].sort((a, b) => a - b) : [];
    const mode = MODES.includes(s?.floors?.mode) ? s.floors.mode : 'one', id = String(s?.id ?? '');
    /** @type {SpaceReq} */
    const o = { id, name: String(s?.name ?? '').trim(), custom: !!s?.custom, qty: num(s?.qty), areaM2: num(s?.areaM2), shape: SHAPES.includes(s?.shape) ? s.shape : 'any',
      floors: { mode, list: mode === 'one' ? fl.slice(0, 1) : fl }, adjacent: [...new Set(Array.isArray(s?.adjacent) ? s.adjacent.map(String) : [])].filter((a) => a !== id && ids.has(a)),
      daylight: !!s?.daylight, frontage: !!s?.frontage };
    if (w !== undefined || d !== undefined) { o.w = w; o.d = d; if (Number.isFinite(w) && Number.isFinite(d)) o.areaM2 = round1(/** @type {number} */ (w) * /** @type {number} */ (d)); }
    return o;
  });
  return { type, spaces };
}

/** The typical brief of one type. @param {BuildingTypeId} type @param {number} [floors] building floors, for the roof space */
export function defaultProgram(type, floors = 24) {
  const ty = TYPES.includes(type) ? type : 'condo';
  return normalise({ type: ty, spaces: CATALOGUE[ty].filter((c) => c.on).map((c) => buildSpace(c, floors)) });
}

/** The typical brief of one type, sized for this building: a small floor gets smaller rooms. @param {BuildingTypeId} type @param {number} floors @param {number} plateM2 typical floor area */
export function typicalProgram(type, floors, plateM2) {
  const k = Math.max(0.3, Math.min(1, plateM2 / 1100)), need = (/** @type {string} */ id) => CATALOGUE[type]?.find((c) => c.id === id)?.floors.mode === 'all';
  return normalise({ type, spaces: defaultProgram(type, floors).spaces.map((s) => (need(s.id) ? s : { ...s, qty: s.qty > 2 ? Math.max(2, Math.round(s.qty * k)) : s.qty, areaM2: Math.max(Math.min(s.areaM2, 10), Math.round(s.areaM2 * k / 5) * 5) })) });
}

/** The brief on a building with n floors: a space on a floor that does not exist moves to the top floor. @param {Program} p @param {number} n */
export function onFloors(p, n) {
  /** @type {string[]} */ const moved = [];
  const spaces = p.spaces.map((s) => {
    if (s.floors.mode === 'all' || s.floors.list.every((x) => x < n)) return s;
    moved.push(s.id);
    return { ...s, floors: { ...s.floors, list: [...new Set(s.floors.list.map((x) => Math.min(x, n - 1)))] } };
  });
  return { program: moved.length ? { ...p, spaces } : p, moved };
}

/** The program in use: the saved one, or the typical brief of the type. @param {Program|null|undefined} program @param {BuildingTypeId} type @param {number} [floors] */
export const effective = (program, type, floors) => program ?? defaultProgram(type, floors);

/** New type, its typical spaces, and the custom spaces of the old brief. @param {Program} program @param {BuildingTypeId} type @param {number} [floors] */
export const switchType = (program, type, floors) => normalise({ type, spaces: [...defaultProgram(type, floors).spaces, ...program.spaces.filter((s) => s.custom)] });

/** Add a custom space. Returns the same program when it is full. @param {Program} program @param {Partial<SpaceReq>} [partial] */
export function addCustom(program, partial = {}) {
  if (program.spaces.length >= MAX_SPACES) return program;
  let k = 1; while (program.spaces.some((s) => s.id === 'custom-' + k)) k++;
  const sp = { name: '', qty: 1, areaM2: 20, shape: 'any', floors: { mode: 'one', list: [0] }, adjacent: [], daylight: false, frontage: false, ...partial, custom: true, id: 'custom-' + k };
  return normalise({ ...program, spaces: [...program.spaces, sp] });
}

/** Field errors. Each is { id, field, code } and code is the end of the text key f28.err.<code>.
 * @param {Program} program @param {{ floors: number }} o floors = number of floors of the building @returns {{ id: string, field: string, code: string }[]} */
export function validate(program, { floors }) {
  /** @type {{ id: string, field: string, code: string }[]} */ const out = [];
  const bad = (/** @type {string} */ id, /** @type {string} */ field, code = field) => out.push({ id, field, code });
  const sp = program?.spaces ?? [], ids = new Set(sp.map((s) => s.id)), within = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b) => Number.isFinite(x) && x >= a && x <= b;
  if (!TYPES.includes(program?.type)) bad('', 'type');
  if (sp.length > MAX_SPACES) bad('', 'count');
  sp.forEach((s, i) => {
    const id = s.id;
    if (!id || sp.findIndex((x) => x.id === id) !== i) bad(id, 'id');
    const nm = typeof s.name === 'string' ? s.name.trim() : '';
    if (nm.length < 1 || nm.length > 40) bad(id, 'name');
    if (!Number.isInteger(s.qty) || !within(s.qty, 1, 200)) bad(id, 'qty');
    if (!within(s.areaM2, 2, 5000)) bad(id, 'areaM2', 'area');
    if (s.w !== undefined || s.d !== undefined) {
      const okW = within(/** @type {number} */ (s.w), 1, 200), okD = within(/** @type {number} */ (s.d), 1, 200);
      if (!okW) bad(id, 'w'); if (!okD) bad(id, 'd');
      if (okW && okD && Math.abs(s.areaM2 - /** @type {number} */ (s.w) * /** @type {number} */ (s.d)) > 0.5) bad(id, 'areaM2', 'dims');
    }
    if (!SHAPES.includes(s.shape)) bad(id, 'shape');
    const f = s.floors;
    if (!f || !MODES.includes(f.mode)) bad(id, 'floors');
    else if (f.mode !== 'all' && (!Array.isArray(f.list) || !f.list.length || (f.mode === 'one' && f.list.length !== 1) || !f.list.every((x) => Number.isInteger(x) && x >= 0 && x < floors))) bad(id, 'floors');
    if (!Array.isArray(s.adjacent) || s.adjacent.some((a) => a === id || !ids.has(a))) bad(id, 'adjacent');
  });
  return out;
}

/** The spaces that sit on one floor (0 = ground). @param {Program} program @param {number} floor */
export const spacesOnFloor = (program, floor) => program.spaces.filter((s) => s.floors.mode === 'all' || s.floors.list.includes(floor));

/** Floor name shown to people: index 0 is "G", index n is n+1 (the same as the plan floor bar). @param {number} i */
export const floorLabel = (i) => (i === 0 ? 'G' : String(i + 1));
/** "G, 3-5" -> [0,2,3,4] (indexes). Accepts G, g, ground, ชั้นล่าง and 1 for the ground floor; 2 and up are the floor numbers. Null when the text is not a floor list. @param {string} str */
export function parseFloors(str) {
  const out = new Set(), at = (/** @type {string} */ x) => (/^(g|ground|ชั้นล่าง|1)$/i.test(x) ? 0 : /^\d{1,3}$/.test(x) && +x > 1 ? +x - 1 : -1);
  for (const tok of String(str).split(/[\s,;]+/).filter(Boolean)) {
    const m = /^([^-–—]+)(?:[-–—]([^-–—]+))?$/.exec(tok);
    if (!m) return null;
    const a = at(m[1]), b = m[2] === undefined ? a : at(m[2]);
    if (a < 0 || b < a) return null;
    for (let x = a; x <= b; x++) out.add(x);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}
/** [0,2,3,4] -> "G, 3–5". Runs of 3 or more are joined. @param {number[]} list */
export function formatFloors(list) {
  const l = [...new Set(list)].sort((a, b) => a - b), out = [];
  for (let i = 0; i < l.length;) {
    let j = i; while (j + 1 < l.length && l[j + 1] === l[j] + 1) j++;
    if (j - i >= 2) out.push(floorLabel(l[i]) + '–' + floorLabel(l[j])); else for (let k = i; k <= j; k++) out.push(floorLabel(l[k]));
    i = j + 1;
  }
  return out.join(', ');
}

/* ---- compact URL form: type*space*space ... ; a space = id_name(hex)_qty_area_w_d_shape_floors_adjacent_flags. Only A-Z a-z 0-9 * _ . - are used. ---- */
const hex = (/** @type {string} */ s) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (/** @type {string} */ s) => { if (!/^([0-9a-f]{2})*$/.test(s)) throw new Error('hex'); return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16))); };
const FM = { one: 'o', some: 's', all: 'a' };

/** @param {Program} p */
export const encode = (p) => [p.type, ...p.spaces.map((s) => [s.id, s.custom ? hex(s.name) : '', s.qty, s.areaM2, s.w ?? '', s.d ?? '', SHAPES.indexOf(s.shape),
  FM[s.floors.mode] + s.floors.list.join('.'), s.adjacent.join('.'), (s.daylight ? 1 : 0) | (s.frontage ? 2 : 0) | (s.custom ? 4 : 0)].join('_'))].join('*');

/** Never throws. Bad input gives the typical brief (condo when the type is unknown). @param {string} str @returns {Program} */
export function decode(str) {
  const s = typeof str === 'string' ? str : '';
  const [ty, ...rest] = s.split('*'), type = /** @type {BuildingTypeId} */ (ty);
  if (!TYPES.includes(type)) return defaultProgram('condo');
  try {
    if (s.length > 20000) throw new Error('long');
    const spaces = rest.map((seg) => {
      const f = seg.split('_');
      if (f.length !== 10) throw new Error('fields');
      const fl = f[7], flags = +f[9], custom = !!(flags & 4), list = (/** @type {string} */ x) => x.split('.').filter(Boolean).map(Number);
      if (!custom && !ALL_IDS.includes(f[0])) throw new Error('id');
      return { id: f[0], name: custom ? unhex(f[1]) : 'f28.sp.' + f[0], custom, qty: num(f[2]), areaM2: num(f[3]), w: opt(f[4]), d: opt(f[5]), shape: SHAPES[+f[6]] ?? 'any',
        floors: { mode: Object.keys(FM).find((k) => FM[/** @type {'one'} */ (k)] === fl[0]), list: list(fl.slice(1)) }, adjacent: f[8].split('.').filter(Boolean), daylight: !!(flags & 1), frontage: !!(flags & 2) };
    });
    const p = normalise({ type, spaces });
    if (validate(p, { floors: 999 }).length) throw new Error('invalid');
    return p;
  } catch { return defaultProgram(type); }
}
