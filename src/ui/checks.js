// @ts-check
// FEAT-12: show the engine's rule-check labels in the chosen language. The engine text is English and stays the key:
// each known sentence is matched by a pattern, and its numbers go into a translated sentence (ck.* keys). Unknown text shows as is.
import { t, has, getLang } from './i18n.js';
import { fmt } from './dom.js';
import { zoneDef } from '../engine/rules/zones.js'; // FEAT-23

const N = '([\\d.,]+)';
// FEAT-27: the use word of the engine ("A hotel", "a shop or commerce building") -> key part. The engine writes the same words for every building type.
const WHO = /** @type {Record<string, string>} */ ({ hotel: 'hotel', office: 'office', 'residential building': 'res', 'shop or commerce building': 'retail' });
const WHO_RE = '(?:hotel|office|residential building|shop or commerce building)';
const who = (/** @type {string} */ w) => t('ck.who.' + WHO[w.replace(/^an? /i, '')]);
const what = (/** @type {string} */ s) => { const m = /^([\d.,]+) rooms$/.exec(s); return m ? t('ck.what.hotel', { n: m[1] }) : t('ck.what.office', { n: s.replace(/ m²( of floor area)?$/, '') }); };

/** Exact sentences: pattern text (from the engine) -> key. @type {[string, string][]} */
const FIXED = [
  ['The floor area limit could not be checked because the plot outline or the building envelope is missing.', 'ck.far.none'],
  ['Building stays under 23 m (not a tall building)', 'ck.hr.low'], ['A tall building is allowed on this plot', 'ck.hr.high'],
  ['Building and every floor stay under 10,000 m² (not extra-large)', 'ck.xl'],
  ['Gap between the building and every plot edge (tall building, 6 m)', 'ck.sb.hr'], ['No floor to check for the setback.', 'ck.sb.none'],
  ['Gap between the building and the road side of the plot', 'ck.sb.road'], ['No road side is marked, so the road setback was not checked.', 'ck.sb.road.none'],
  ['Gap between the building and the neighbours', 'ck.clear'], ['No neighbour side to check.', 'ck.clear.none'],
  ['The setbacks could not be checked because the plot outline or the building envelope is missing.', 'ck.sb.missing'],
  ['No road height limit applies (no road side is marked).', 'ck.plane.none'], ['No floor to check for the road height limit.', 'ck.plane.nofloor'],
  ['Building stays under the road height limit (2 × distance to the far side of the road)', 'ck.plane'],
  ['Building stays inside the plot', 'ck.site'], ['The building position could not be checked against the plot.', 'ck.site.none'],
  ['The open space could not be measured.', 'ck.open.nomeasure'], ['The open space could not be checked because the plot outline or the building type is missing.', 'ck.open.missing'],
  ['At least half of the open space is planted (soft ground, not fire lane)', 'ck.perv'], ['No fire-engine lane is needed for a low-rise building.', 'ck.lane.none'],
  ['A condominium is allowed in this zone. The plan sets no height limit.', 'ck.use.res'],
  ['The use and parking rules could not be checked because the building type is missing.', 'ck.use.missing'],
  ['Enough car parking spaces', 'ck.park'],
  ['Parking for the shop part is not checked (the shop parking class is not known).', 'ck.park.shop'],
  ['Not checked: the shop parking class (art 84 (5), (16) or (18)) is not known, so no rate is applied.', 'ck.park.retail'], ['Airport height limits do not apply to inner sites more than 15 km from both airports.', 'ck.eia.air'],
  ['Floor areas add up to the stated total', 'ck.fa1'], ['Floor table adds up to the stated total', 'ck.fa2'],
  ['There is no design to check.', 'ck.nodesign'], ['The checks could not be completed.', 'ck.fail'],
];
const FIXED_MAP = new Map(FIXED);

/** Patterns with numbers: [regex, key, names of the groups]. @type {[RegExp, string, string[]][]} */
const PATTERNS = [
  [/^Total floor area within the limit \(FAR ([\d.]+) : 1\)$/, 'ck.far', ['far']],
  [new RegExp(`^Open space is large enough \\(${N}% of the plot\\)$`), 'ck.open', ['p']],
  [new RegExp(`^A 6 m fire-engine lane runs round the building \\(${N} m²\\)\\. It is not counted as planted\\.$`), 'ck.lane', ['m']],
];

/** The label of a check in the chosen language. @param {{ label: string }} c */
export function checkLabel(c) {
  const s = c.label, k = FIXED_MAP.get(s);
  if (k) return t(k);
  for (const [re, key, names] of PATTERNS) { const m = re.exec(s); if (m) return t(key, Object.fromEntries(names.map((n, i) => [n, m[i + 1]]))); }
  const eia = /^(An EIA is likely required|No EIA trigger found) \((.+)\)\. Check with an expert\.$/.exec(s);
  if (eia) return t(eia[1].startsWith('An') ? 'ck.eia.yes' : 'ck.eia.no', { why: eiaWhy(eia[2]) });
  let m = new RegExp(`^Size is unknown\\. (An? ${WHO_RE}) above (.+?) needs a road (\\d+) m wide or a station within (\\d+) m\\.$`).exec(s);
  if (m) return t('ck.use.unk', { who: who(m[1]), what: what(m[2]), r: m[3], s: m[4] });
  m = /^No extra road condition\. The (hotel|office|building) is not above (.+)\.$/.exec(s);
  if (m) return t('ck.use.free', { the: t('ck.the.' + m[1]), what: what(m[2]) });
  m = new RegExp(`^Not checked: the use rules for this zone are not read yet, so (an? ${WHO_RE}) is not tested against them\\.$`).exec(s);
  if (m) return t('ck.use.nochk', { who: who(m[1]) });
  m = new RegExp(`^(An? ${WHO_RE}) has no size limit at plan level in this zone\\.$`).exec(s);
  if (m) return t('ck.use.nolimit', { who: who(m[1]) });
  m = new RegExp(`^(An? ${WHO_RE}) above (.+?) is not allowed in this zone\\.\\s*$`).exec(s);
  if (m) return t('ck.use.ban', { who: who(m[1]), what: what(m[2]) });
  m = new RegExp(`^(An? ${WHO_RE}) above (.+?) needs a road at least (\\d+) m wide or a station within (\\d+) m\\. Road: (unknown|[\\d.]+ m)( \\(ok\\))?\\. (?:Station: ([\\d.]+) m( \\(ok\\))?\\.|Station distance is unknown, so it is treated as not near\\.)$`).exec(s);
  if (m) {
    const road = m[5] === 'unknown' ? t('ck.road.unk') : m[5] + (m[6] ? ' ' + t('ck.ok') : ''), stn = m[7] ? t('ck.stn.v', { v: m[7] }) + (m[8] ? ' ' + t('ck.ok') : '') : t('ck.stn.unk');
    return t('ck.use.need', { who: who(m[1]), what: what(m[2]), r: m[3], s: m[4], road, stn });
  }
  return s;
}

/** @param {string} w the reason inside the brackets of an EIA row */
function eiaWhy(w) {
  let m = /^condo trigger: ([\d,]+) units or ([\d,]+) m²$/.exec(w);
  if (m) return t('ck.eia.condo', { a: m[1], b: m[2] });
  m = /^office trigger: ([\d,]+) m or ([\d,]+) m²$/.exec(w);
  if (m) return t('ck.eia.office', { a: m[1], b: m[2] });
  m = /^hotel trigger: ([\d,]+) rooms$/.exec(w);
  return m ? t('ck.eia.hotel', { a: m[1] }) : w;
}

/** An option note in the chosen language: the code picks the text, the engine numbers (v) fill it. Unknown code: the English text.
 * @param {{ code: string, text: string, v?: Record<string, number|string> }} n */
export function noteText(n) {
  // FEAT-27: the use cap note has a hotel (rooms) form and an m² form; a banned tier has no road.
  const k = n.code === 'USE_CAP' ? 'note.USE_CAP.' + (n.v?.road ? '' : 'ban.') + (n.v?.type === 'hotel' ? 'hotel' : n.v?.road && n.v?.type === 'office' ? 'office' : 'other')
    : 'note.' + n.code + (n.v?.type ? '.' + n.v.type : '');
  if (!has(k)) return n.text;
  return t(k, Object.fromEntries(Object.entries(n.v ?? {}).map(([a, b]) => [a, typeof b === 'number' ? fmt(b) : b])));
}

/** A floor-table row name from its fields (the engine label stays English for tests and the JSON export).
 * @param {{ label: string, from?: number, to?: number, count?: number, floors?: number, use?: string }} r */
export function rowLabel(r) {
  if (r.from === undefined || r.to === undefined || !r.use) return r.label;
  const below = r.from < 0, n = r.count ?? r.floors ?? 1, lo = below ? -r.from : r.from + 1, hi = below ? -r.to : r.to + 1;
  const use = has('row.use.' + r.use) ? t('row.use.' + r.use) : r.use;
  const k = !below && r.from === 0 && n === 1 ? 'row.ground' : (below ? 'row.b' : 'row.f') + (n === 1 ? '1' : 'n');
  return t(k, { a: lo, b: hi, use });
}

/** Road class word from the city map (principal, main, collector, local). @param {string} c */
export const roadClass = (c) => (has('rc.' + c) ? t('rc.' + c) : c);

/** Sentences the engine makes about a plot or a design that cannot be made. Matched from the start, so joined reasons work too.
 * [pattern, key, names of the groups] @type {[RegExp, string, string[]][]} */
const REASONS = [
  [/The plot needs at least 3 corners\./, 'ev.corners3', []], [/The plot needs at least 3 corners after cleaning\./, 'ev.corners3', []],
  [/The plot has more than 500 corners\. Simplify the outline\./, 'ev.corners', []], [/The plot has more than 60 corners\. Simplify the outline\./, 'ev.corners', []],
  [/One corner has a coordinate that is not a valid longitude and latitude\./, 'ev.coord', []], [/The plot outline crosses itself\./, 'ev.cross', []],
  [/The plot is smaller than 100 square metres\./, 'ev.small', []], [/The plot is larger than 50,000 square metres\./, 'ev.large', []], [/The plot is outside Bangkok\. These rules apply in Bangkok only\./, 'ev.outside', []],
  [/unsupported inputs version/, 'ev.version', []], [/The plot could not be worked out\. Check the outline and try again\./, 'ev.crash', []],
  [/The road width is unknown\./, 'ev.road.unk', []], [/The road is ([\d.]+) m wide\. A tall or very large building needs a road at least (\d+) m wide\./, 'ev.road.narrow', ['w', 'min']],
  [/The plot side on the road is unknown\./, 'ev.front.unk', []], [/The plot side on the road is ([\d.]+) m\. It must be at least (\d+) m\./, 'ev.front.short', ['w', 'min']],
  [/The road must be continuous to another public road with ROW ≥ (\d+) m\./, 'ev.cont.big', ['w']],
  [/The road must stay at least (\d+) m wide all the way to another road of that width\./, 'ev.cont', ['w']],
  [/The floor area is unknown\./, 'ev.gfa.unk', []], [/Floor area above ([\d,]+) m² needs a road at least (\d+) m wide\./, 'ev.gfa.big', ['a', 'w']],
  [/Mark the side of the plot that faces the road\./, 'ev.mark', []], [/The setbacks leave no room for a tall building on this plot\./, 'ev.noroom.hr', []],
  [/The setbacks leave no room to build\./, 'ev.noroom', []], [/The envelope could not be computed\./, 'ev.env', []], [/No building is allowed here\./, 'ev.none', []],
  [/The plot outline is not valid, so no design was made\./, 'ev.badring', []], [/The setbacks leave no room to build, so no design was made\./, 'ev.noenv', []],
  [/No building is allowed on this plot with these settings, so no design was made\./, 'ev.notallowed', []],
  [/No terraced design fits the open space and planted area rules on this plot\./, 'ev.noA', []],
  [/A slender tower of at least 300 m² per floor does not fit this plot with the open space and planted area rules\./, 'ev.noB', []],
  [/Two towers of at least 300 m² per floor, (\d+) m apart, do not fit this plot with the open space and planted area rules\./, 'ev.noC', ['gap']],
  [/No design fits this plot with these settings\./, 'ev.nofit', []],
  [/Zone (\S+) \((.+?)\) is not a housing or commercial zone, so this tool cannot check a building there\./, 'ev.zone.unsup', ['code', 'nm']], // FEAT-23
];

/** An engine refusal or reason in the chosen language. Text that is not known shows as it is. @param {string} s */
export function engineText(s) {
  if (typeof s !== 'string') return s;
  const out = [];
  for (let rest = s.trim(); rest;) {
    const hit = REASONS.map(([re, key, names]) => ({ m: new RegExp('^' + re.source).exec(rest), key, names })).find((x) => x.m);
    if (!hit?.m) return s;
    const g = /** @type {RegExpExecArray} */ (hit.m);
    out.push(t(hit.key, Object.fromEntries(hit.names.map((n, i) => [n, n === 'nm' && getLang() === 'th' ? zoneDef(g[1])?.nameTh ?? g[i + 1] : g[i + 1]]))));
    rest = rest.slice(hit.m[0].length).trim();
  }
  return out.join(' ');
}

/** Rule card text of a zone use rule (value or note) in the chosen language. The engine writes it for every zone except ย.10. Unknown text shows as is.
 * FEAT-23/27. @param {string} s */
export function useRuleText(s) {
  if (typeof s !== 'string') return s;
  if (/^Not checked\.?$/.test(s)) return t('f23.use.unchecked');
  let m = /^Zone (\S+), plan 2556 art (.*)\.$/.exec(s);
  if (m) return m[2] ? t('ck.rn.zone', { code: m[1], art: m[2] }) : t('ck.rn.unread', { code: m[1] });
  m = /^The use rules of zone (\S+) are not read yet\.$/.exec(s);
  if (m) return t('ck.rn.unread', { code: m[1] });
  if (s.startsWith('Residential floors follow')) return t('ck.rn.mixed');
  m = /^(Residential building|Office|Hotel|Shop or commerce): (.+)\.$/.exec(s);
  if (!m) return s;
  const key = { 'Residential building': 'res', Office: 'office', Hotel: 'hotel', 'Shop or commerce': 'retail' }[m[1]];
  if (m[2] === 'no size limit at plan level') return t('ck.rn.free', { who: t('ck.who.' + key) });
  const tiers = m[2].split('; ').map((x) => {
    const q = /^above ([\d,]+) (rooms|m²) (?:(not allowed)|needs a road (\d+) m wide or a station within (\d+) m)$/.exec(x);
    return q ? t(q[3] ? 'ck.rn.ban' : 'ck.rn.need', { n: q[1], u: q[2] === 'rooms' ? t('ck.unit.rooms') : 'm²', r: q[4] ?? '', s: q[5] ?? '' }) : x;
  });
  return t('ck.rn.tiers', { who: t('ck.who.' + key), tiers: tiers.join('; ') });
}
