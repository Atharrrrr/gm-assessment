// @ts-check
// FEAT-23: all zones of the Bangkok plan 2556 as data, with plan-level use rules per building type (FEAT-27).
// Source: Gazette vol 130 part 41 ก (16 May 2013), arts 8-33 and 36-37. Notes: knowledge/research-zones-types.md.
/** @typedef {import('../p3').ZoneDef} ZoneDef @typedef {import('../p3').UseRule} UseRule @typedef {import('../p3').BuildingTypeId} BuildingTypeId */
/** One tier: a size above `over` needs ROW >= minRowM or a station within 500 m. `banned` = no exception.
 * @typedef {{ over: number, minRowM?: number, banned?: boolean }} Tier
 * @typedef {UseRule & { tiers?: Tier[], unit?: 'rooms' | 'm2' }} UseRuleT */

export const STATION_M = 500; // art 37: from the platform edge
const SRC = 'https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf';
const T = (/** @type {number} */ over, /** @type {number} */ minRowM) => ({ over, minRowM });
const B = (/** @type {number} */ over) => ({ over, banned: true });

/** @param {string} art @param {'rooms'|'m2'} unit @param {Tier[]} tiers @param {string} what @returns {UseRuleT} */
const rule = (art, unit, tiers, what) => ({
  allowed: tiers.length ? 'conditional' : true, tiers, unit, article: art, tag: 'V',
  ...(tiers[0] ? { [unit === 'rooms' ? 'maxRooms' : 'maxGfaM2']: tiers[0].over, minRowM: tiers[0].minRowM, nearStationM: STATION_M } : {}),
  note: tiers.length ? `${what}: ${tiers.map((t) => `above ${t.over.toLocaleString('en')} ${unit === 'rooms' ? 'rooms' : 'm²'} ${t.banned ? 'not allowed' : `needs a road ${t.minRowM} m wide or a station within ${STATION_M} m`}`).join('; ')}.` : `${what}: no size limit at plan level.`,
});
const FREE = (/** @type {string} */ art, /** @type {string} */ what) => rule(art, 'm2', [], what);
const UNKNOWN = /** @type {UseRuleT} */ ({ allowed: 'unknown', note: 'Not checked.', article: '', tag: 'I' });

/** Use rules by zone: hotel rooms, retail m2, office m2, condo m2 (residential floor area). Items per article.
 * @type {Record<string, [string, Tier[], Tier[], Tier[], Tier[]]>} */
const USE = {
  'ย.8': ['15 (8), (11), (12)', [T(50, 16)], [T(5000, 16), T(10000, 30)], [T(1000, 12), T(2000, 16), T(5000, 30), B(10000)], []],
  'ย.9': ['16 (8), (9), (10)', [T(80, 12)], [T(5000, 12), T(10000, 16)], [T(10000, 16)], []],
  'ย.10': ['17 (8), (9), (10)', [T(80, 12)], [T(5000, 12), T(10000, 16)], [T(10000, 12)], []],
  'พ.1': ['18 (8)-(11)', [T(80, 16)], [T(5000, 16), B(10000)], [T(5000, 16), B(10000)], [B(5000)]],
  'พ.2': ['19 (8)-(11)', [T(80, 16)], [T(5000, 16), T(10000, 30)], [T(5000, 16), T(10000, 30)], [T(5000, 16), T(10000, 30)]],
  'พ.3': ['20 (8)-(11)', [T(80, 16)], [T(5000, 12), T(10000, 30)], [T(5000, 16), T(10000, 30)], [T(5000, 16), T(10000, 30)]],
  'พ.4': ['21 (8)-(10)', [T(80, 16)], [T(10000, 16)], [T(10000, 16)], []],
  'พ.5': ['22 (8)-(10)', [T(80, 12)], [T(10000, 16)], [T(10000, 12)], []],
};

/** @param {string} code @returns {Record<string, UseRuleT>} */
function useRulesOf(code) {
  const u = USE[code];
  if (!u) return Object.fromEntries(['condo', 'office', 'hotel', 'retail', 'mixed'].map((k) => [k, UNKNOWN]));
  const [art, hotel, retail, office, condo] = u;
  const condoR = condo.length ? rule(art, 'm2', condo, 'Residential building') : FREE(art, 'Residential building');
  return {
    condo: condoR, office: rule(art, 'm2', office, 'Office'), hotel: rule(art, 'rooms', hotel, 'Hotel'),
    retail: rule(art, 'm2', retail, 'Shop or commerce'),
    mixed: { ...condoR, allowed: 'conditional', note: 'Residential floors follow the residential rule. The shop podium follows the retail rule. Both must pass.', article: art },
  };
}

// code, group, Thai name, English name, colour, FAR, OSR, article, status
/** @type {[string, ZoneDef['group'], string, string, string, number|null, number|null, string, ZoneDef['status']][]} */
const ROWS = [
  ['ย.1', 'ย', 'ที่อยู่อาศัยหนาแน่นน้อย', 'Low-density residential', '#F2D64B', 1, 40, '8', 'preview'],
  ['ย.2', 'ย', 'ที่อยู่อาศัยหนาแน่นน้อย', 'Low-density residential', '#F2D64B', 1.5, 20, '9', 'preview'],
  ['ย.3', 'ย', 'ที่อยู่อาศัยหนาแน่นน้อย', 'Low-density residential', '#F2D64B', 2.5, 12.5, '10', 'preview'],
  ['ย.4', 'ย', 'ที่อยู่อาศัยหนาแน่นน้อย', 'Low-density residential', '#F2D64B', 3, 10, '11', 'preview'],
  ['ย.5', 'ย', 'ที่อยู่อาศัยหนาแน่นปานกลาง', 'Medium-density residential', '#F29A3C', 4, 7.5, '12', 'preview'],
  ['ย.6', 'ย', 'ที่อยู่อาศัยหนาแน่นปานกลาง', 'Medium-density residential', '#F29A3C', 4.5, 6.5, '13', 'preview'],
  ['ย.7', 'ย', 'ที่อยู่อาศัยหนาแน่นปานกลาง', 'Medium-density residential', '#F29A3C', 5, 6, '14', 'preview'],
  ['ย.8', 'ย', 'ที่อยู่อาศัยหนาแน่นมาก', 'Very-high-density residential', '#8B5A2B', 6, 5, '15', 'supported'],
  ['ย.9', 'ย', 'ที่อยู่อาศัยหนาแน่นมาก', 'Very-high-density residential', '#8B5A2B', 7, 4.5, '16', 'supported'],
  ['ย.10', 'ย', 'ที่อยู่อาศัยหนาแน่นมาก', 'Very-high-density residential', '#8B5A2B', 8, 4, '17', 'supported'],
  ['พ.1', 'พ', 'พาณิชยกรรม (ศูนย์ชุมชน)', 'Commercial: community centre', '#D8353A', 5, 6, '18', 'supported'],
  ['พ.2', 'พ', 'พาณิชยกรรม (ศูนย์ชุมชนชานเมือง)', 'Commercial: suburban centre', '#D8353A', 6, 5, '19', 'supported'],
  ['พ.3', 'พ', 'พาณิชยกรรม (ศูนย์พาณิชยกรรมของเมือง)', 'Commercial: city centre', '#D8353A', 7, 4.5, '20', 'supported'],
  ['พ.4', 'พ', 'พาณิชยกรรม (ศูนย์พาณิชยกรรมรอง)', 'Commercial: secondary centre', '#D8353A', 8, 4, '21', 'supported'],
  ['พ.5', 'พ', 'พาณิชยกรรม (ศูนย์พาณิชยกรรมหลัก)', 'Commercial: main centre', '#D8353A', 10, 3, '22', 'supported'],
  ['อ.1', 'อ', 'อุตสาหกรรมและคลังสินค้า', 'Industry (low pollution)', '#8E5BB5', 2, 15, '23', 'unsupported'],
  ['อ.2', 'อ', 'อุตสาหกรรมและคลังสินค้า', 'Industry', '#8E5BB5', 1.5, 20, '24', 'unsupported'],
  ['อ.3', 'อ', 'คลังสินค้า', 'Warehouse', '#C98FB0', 1, 40, '25', 'unsupported'],
  ['ก.1', 'ก', 'อนุรักษ์ชนบทและเกษตรกรรม', 'Rural conservation', '#B9D9B0', 0.5, 100, '26', 'unsupported'],
  ['ก.2', 'ก', 'อนุรักษ์ชนบทและเกษตรกรรม', 'Rural conservation', '#B9D9B0', 1, 40, '27', 'unsupported'],
  ['ก.3', 'ก', 'อนุรักษ์ชนบทและเกษตรกรรม', 'Rural conservation', '#B9D9B0', 0.5, 100, '28', 'unsupported'],
  ['ก.4', 'ก', 'ชนบทและเกษตรกรรม', 'Rural and agriculture', '#6DBE6D', 1, 40, '29', 'unsupported'],
  ['ก.5', 'ก', 'ชนบทและเกษตรกรรม', 'Rural community', '#6DBE6D', 1, 40, '30', 'unsupported'],
  ['ศ.1', 'ศ', 'อนุรักษ์ศิลปวัฒนธรรม', 'Thai culture conservation', '#C9A77C', 3, 10, '31', 'unsupported'],
  ['ศ.2', 'ศ', 'อนุรักษ์ศิลปวัฒนธรรม', 'Thai culture conservation', '#C9A77C', 4, 7.5, '32', 'unsupported'],
  ['ส.', 'ส', 'สถาบันราชการ สาธารณูปโภค', 'Government and public utility', '#4A90C2', null, null, '33', 'unsupported'],
];

/** @type {readonly ZoneDef[]} */
export const ZONE_DEFS = Object.freeze(ROWS.map(([code, group, nameTh, nameEn, colour, far, osrPctGfa, art, status]) => Object.freeze({
  code, group, nameTh, nameEn, colour, far, osrPctGfa, article: `Plan 2556 art ${art}`, source: SRC,
  tag: /** @type {'V'} */ ('V'), status, useRules: /** @type {any} */ (status === 'supported' ? useRulesOf(code) : {}),
})));

const BY_CODE = new Map(ZONE_DEFS.map((z) => [z.code, z]));

/** Normal form of a zone code: 'ย.10', from 'ย.10-10', 'ย. ๑๐', 'ย10'. Returns '' for anything else.
 * @param {unknown} code */
export function normZone(code) {
  if (typeof code !== 'string') return '';
  const s = code.replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d))).replace(/\s+/g, '');
  const m = /^([ยพอกศส])\.?(\d*)/.exec(s);
  return m ? `${m[1]}.${m[2]}` : '';
}

/** @param {unknown} code @returns {ZoneDef | undefined} */
export const zoneDef = (code) => BY_CODE.get(normZone(code));

/** Size limit of one rule for this road and station. Infinity = no limit; first unmet tier sets the limit.
 * @param {UseRuleT | undefined} r @param {{ rowM?: number, nearStationM?: number }} c */
export function maxSize(r, c) { const t = capTier(r, c); return t ? t.over : Infinity; }

/** The first tier the road and station do not meet, or null.
 * @param {UseRuleT | undefined} r @param {{ rowM?: number, nearStationM?: number }} c @returns {Tier | null} */
export function capTier(r, c) {
  if (!r || !r.tiers) return null;
  const near = typeof c.nearStationM === 'number' && c.nearStationM <= STATION_M;
  const wide = (/** @type {number} */ m) => typeof c.rowM === 'number' && Number.isFinite(c.rowM) && c.rowM >= m;
  for (const t of r.tiers) if (t.banned || !(wide(/** @type {number} */ (t.minRowM)) || near)) return t;
  return null;
}
