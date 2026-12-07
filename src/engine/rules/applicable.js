// @ts-check
// FEAT-05: pure rule functions for zone ย.10 (setbacks, bonus, gate, open space, use, parking, EIA, row filter).
import { RULESET, params as P, zoneParams } from './bkk-2556-y10.js';
import { zoneDef, maxSize, STATION_M } from './zones.js';
/** @typedef {import('../types').RuleRow} RuleRow */
/** @typedef {{ z0: number, z1: number, road: number, neighbour: number }} SetbackBand */

/** @param {unknown} n @returns {n is number} */
const ok = (n) => typeof n === 'number' && Number.isFinite(n);
const num = (/** @type {unknown} */ n) => (ok(n) ? /** @type {number} */ (n) : 0);

/**
 * Art 50: road-edge setback from the plot line (A-2: centreline at ROW/2). Bad input gives 0; the caller flags it.
 * @param {number} rowM
 */
export function art50Setback(rowM) {
  if (!ok(rowM) || rowM < 0) return 0;
  const w = rowM;
  if (w < P.rowSmall) return Math.max(0, P.sbCentreSmall - w / 2);
  if (w < P.rowMid) return Math.max(0, P.sbCentreMid - w / 2);
  if (w <= P.rowWide) return w / P.sbDiv;
  return P.sbWide;
}

/**
 * Low-rise bands (04 §5, A-13): road edge and neighbour edge setbacks per height band.
 * Art 54 gives 3 m from floor 3 or above 9 m, whichever is lower; floor 3 starts at groundF2f + f2f.
 * @param {number} rowM
 * @param {{ groundF2f?: number, f2f?: number }} [h] floor heights in m (A-6)
 * @returns {SetbackBand[]}
 */
export function lowRiseBands(rowM, h) {
  const a = art50Setback(rowM);
  const { groundF2f = 4.5, f2f = 3.0 } = h || {};
  const f3 = (ok(groundF2f) && groundF2f > 0 ? groundF2f : 4.5) + (ok(f2f) && f2f > 0 ? f2f : 3.0);
  const zs = Math.min(P.openingsH, f3);
  const nearN = Math.max(P.openingsNear, P.clearLow);
  const farN = Math.max(P.openingsFar, P.clearHigh);
  const road = Math.max(a, P.clearLow);
  return [
    { z0: 0, z1: zs, road, neighbour: nearN },
    { z0: zs, z1: P.clearH, road, neighbour: farN },
    { z0: P.clearH, z1: P.hrHeight, road: Math.max(a, P.clearHigh), neighbour: farN },
  ];
}

/**
 * High-rise: one band, all edges 6 m (MR33 art 4).
 * @returns {SetbackBand[]}
 */
export function highRiseBands() {
  return [{ z0: 0, z1: Infinity, road: P.sbHr, neighbour: P.sbHr }];
}

/**
 * FAR bonus in percent of zone FAR. Art 52, 55, 56; total capped at 20 (art 57). Public open space is not offered (Q-4).
 * @param {{ lowIncomeM2?: number, retentionM3?: number, greenLevel?: number }} bonus
 * @param {number} siteArea
 * @param {number} [far] zone FAR (default ย.10)
 */
export function bonusPct(bonus, siteArea, far = P.far) {
  const A = num(siteArea), b = bonus || {};
  const cap = P.bonusMaxPct;
  const lowIncome = A > 0 ? ((P.lowIncomeMult * Math.max(0, num(b.lowIncomeM2))) / (far * A) * 100) : 0; // raw; the total is capped below
  const need = A / P.retentionM2PerM3; // 1 m³ per 50 m² of site
  const v = Math.max(0, num(b.retentionM3));
  const retention = A > 0 && v >= need ? P.retentionPctPerUnit * v / need : 0;
  const lvl = b.greenLevel;
  const green = typeof lvl === 'number' && Number.isInteger(lvl) && lvl >= 1 && lvl <= 4 ? lvl * P.greenStepPct : 0;
  const sum = lowIncome + retention + green;
  return { pct: Math.min(cap, sum), parts: { lowIncome, retention, green }, capped: sum > cap };
}

/**
 * MR33 art 2 gate for high-rise or extra-large buildings. Reasons are plain English.
 * @param {{ rowM?: unknown, frontageM?: unknown, continuous?: unknown, gfa?: unknown }} [c]
 * @returns {{ allowed: boolean, reasons: string[] }}
 */
export function highRiseGate(c) {
  const { rowM, frontageM, continuous, gfa } = c || {};
  /** @type {string[]} */
  const reasons = [];
  if (!ok(rowM)) reasons.push('The road width is unknown.');
  else if (rowM < P.rowHr) reasons.push(`The road is ${rowM} m wide. A tall or very large building needs a road at least ${P.rowHr} m wide.`);
  if (!ok(frontageM)) reasons.push('The plot side on the road is unknown.');
  else if (frontageM < P.frontMin) reasons.push(`The plot side on the road is ${Math.floor(frontageM * 10) / 10} m. It must be at least ${P.frontMin} m.`);
  const big = ok(gfa) && gfa > P.gfaXl;
  if (continuous !== true) reasons.push(big
    ? `The road must be continuous to another public road with ROW ≥ ${P.rowXl} m.`
    : `The road must stay at least ${P.rowHr} m wide all the way to another road of that width.`);
  if (!ok(gfa)) reasons.push('The floor area is unknown.');
  else if (big && !(ok(rowM) && rowM >= P.rowXl)) reasons.push(`Floor area above ${P.gfaXl.toLocaleString('en')} m² needs a road at least ${P.rowXl} m wide.`);
  return { allowed: reasons.length === 0, reasons };
}

/**
 * Required open space: larger of (site share) and (4 % of GFA). Pervious minimum is 50 % of the required value here;
 * the checker re-applies 50 % to the open space actually provided (Q-3).
 * @param {'condo'|'office'|'hotel'|'retail'|'mixed'} type
 * @param {number} siteArea
 * @param {number} gfa
 * @param {number} [osrPct] zone OSR in % of GFA (default ย.10)
 */
export function openSpace(type, siteArea, gfa, osrPct = P.osrPctGfa) {
  const A = Math.max(0, num(siteArea)), G = Math.max(0, num(gfa));
  const pct = type === 'condo' || type === 'mixed' ? P.openResPct : P.openOtherPct; // mixed: any residential gives 30 % (MR33 art 6)
  const bySite = (pct / 100) * A, byGfa = (osrPct / 100) * G;
  const requiredM2 = Math.max(bySite, byGfa);
  return { requiredM2, pctOfSite: A > 0 ? (requiredM2 / A) * 100 : 0, fromGfa: byGfa > bySite, perviousMinM2: (P.perviousPct / 100) * requiredM2 };
}

/** Rule id, size label and unit per type. Mixed is two parts.
 * @type {Record<string, { id: string, who: string, unit: string, rooms?: boolean }>} */
const USE_META = {
  condo: { id: 'R-USE-RES', who: 'A residential building', unit: 'm²' },
  office: { id: 'R-USE-OFFICE', who: 'An office', unit: 'm²' },
  hotel: { id: 'R-USE-HOTEL', who: 'A hotel', unit: 'rooms', rooms: true },
  retail: { id: 'R-USE-RETAIL', who: 'A shop or commerce building', unit: 'm²' },
};

/** One part (condo, office, hotel or retail) of the plan use rule for one zone.
 * @param {string} part @param {any} def @param {unknown} size @param {{ rowM?: number, nearStationM?: number }} c
 * @returns {{ ruleId: string, pass: boolean | 'info', text: string, size?: number, limit?: number, unit?: string, unchecked?: boolean }} */
function usePart(part, def, size, c) {
  const m = USE_META[part], r = def && def.useRules ? def.useRules[part] : undefined;
  if (!r || r.allowed === 'unknown') return { ruleId: m.id, pass: 'info', unchecked: true, text: `Not checked: the use rules for this zone are not read yet, so ${m.who.toLowerCase()} is not tested against them.` };
  const tiers = r.tiers || [];
  if (!tiers.length) return { ruleId: m.id, pass: 'info', text: part === 'condo' ? 'A condominium is allowed in this zone. The plan sets no height limit.' : `${m.who} has no size limit at plan level in this zone.` };
  const first = tiers[0], what = m.rooms ? `${first.over} rooms` : `${first.over.toLocaleString('en')} m² of floor area`;
  const lim = maxSize(r, c), common = { unit: m.unit, limit: Number.isFinite(lim) ? lim : first.over };
  if (typeof size !== 'number' || !ok(size)) return { ruleId: m.id, pass: 'info', ...common, text: `Size is unknown. ${m.who} above ${what} needs a road ${first.minRowM} m wide or a station within ${STATION_M} m.` };
  if (size <= first.over) return { ruleId: m.id, pass: true, ...common, size, text: `No extra road condition. The ${part === 'hotel' ? 'hotel' : part === 'office' ? 'office' : 'building'} is not above ${what}.` };
  const t = tiers.filter((x) => size > x.over).pop() || first, rowM = c.rowM, near = c.nearStationM;
  const pass = size <= lim;
  const need = t.banned ? 'is not allowed in this zone' : `needs a road at least ${t.minRowM} m wide or a station within ${STATION_M} m`;
  const text = `${m.who} above ${t.over.toLocaleString('en')} ${m.unit} ${need}. ` + (t.banned ? '' :
    `Road: ${ok(rowM) ? rowM + ' m' : 'unknown'}${pass ? ' (ok)' : ''}. ` + (ok(near) ? `Station: ${near} m${pass && Number(near) <= STATION_M ? ' (ok)' : ''}.` : 'Station distance is unknown, so it is treated as not near.'));
  return { ruleId: m.id, pass, ...common, size, text };
}

/**
 * Plan use conditions for the zone (arts 8-33, tiers in zones.js). Unknown station distance counts as not near.
 * A zone with unread use rules gives a "not checked" row (`unchecked: true`), never a pass.
 * Mixed = residential part (`resM2`, default gfa - retail) and retail podium (`retailM2`).
 * @param {{ type?: string, zone?: string, gfa?: number, rooms?: number, rowM?: number, nearStationM?: number, retailM2?: number, resM2?: number }} [c]
 * @returns {{ ruleId: string, pass: boolean | 'info', text: string, size?: number, limit?: number, unit?: string, unchecked?: boolean }[]}
 */
export function useConditions(c) {
  const { type, gfa, rooms, retailM2, resM2 } = c || {};
  const def = zoneDef(c && c.zone != null ? c.zone : 'ย.10');
  if (type === 'mixed') {
    const g = typeof gfa === 'number' && ok(gfa) ? gfa : undefined, rt = typeof retailM2 === 'number' ? retailM2 : undefined;
    return [usePart('condo', def, typeof resM2 === 'number' ? resM2 : g !== undefined && rt !== undefined ? g - rt : undefined, c || {}), usePart('retail', def, rt, c || {})];
  }
  if (type !== 'condo' && type !== 'office' && type !== 'hotel' && type !== 'retail') return [];
  return [usePart(type, def, type === 'hotel' ? rooms : type === 'condo' ? gfa : gfa, c || {})];
}

/**
 * Art 5(101): large building. Unknown height counts as under 15 m.
 * @param {number} gfa
 * @param {number|undefined} h
 */
const isLarge = (gfa, h) => gfa > P.largeArea || (num(h) >= P.largeH && gfa > P.largeHArea);

/**
 * Hotel art 84(2). Fractions round up.
 * @param {number} n rooms
 */
function hotelCars(n) {
  if (n <= 0) return 0;
  const first = Math.min(n, P.hotelTier);
  let c = P.hotelFirstCars + Math.max(0, Math.ceil((first - P.hotelFirstRooms) / P.hotelPer));
  if (n > P.hotelTier) c += Math.ceil((n - P.hotelTier) / P.hotelPerTier);
  return c;
}

/**
 * Number of units in a unit list, counting only entries of at least `minM2` each.
 * @param {unknown} units
 * @param {number} [minM2]
 */
const unitCount = (units, minM2 = 0) => (Array.isArray(units)
  ? units.reduce((t, u) => t + (u && num(u.areaM2) >= minM2 ? Math.max(0, Math.floor(num(u.count))) : 0), 0)
  : 0);

/**
 * Required parking. The larger of the use rate and (for large buildings) 1 per 120 m² governs (art 84(16), 85).
 * Condo: art 84(3) counts units that are each 60 m² or more.
 * @param {{ type?: string, gfa?: number, units?: { count: number, areaM2: number }[], rooms?: number, heightM?: number }} [c]
 */
export function parking(c) {
  const { type, gfa, units, rooms, heightM } = c || {};
  const g = Math.max(0, num(gfa));
  const large = isLarge(g, heightM) ? Math.ceil(g / P.parkLargeGfa) : 0;
  let use = 0, label = '';
  if (type === 'retail') return { required: 0, checked: false, basis: 'Not checked: the shop parking class (art 84 (5), (16) or (18)) is not known, so no rate is applied.' };
  if (type === 'condo' || type === 'mixed') {
    use = unitCount(units, P.parkUnitM2);
    label = `1 per unit of ${P.parkUnitM2} m² or more${type === 'mixed' ? ' (homes only; the shop part is not checked)' : ''}`;
  } else if (type === 'office') {
    use = Math.ceil(g / P.parkOfficeGfa);
    label = `1 per ${P.parkOfficeGfa} m²`;
  } else if (type === 'hotel') {
    use = hotelCars(num(rooms));
    label = `hotel rate for ${num(rooms)} rooms`;
  } else return { required: 0, checked: false, basis: 'Unknown building type.' };
  return { required: Math.max(use, large), checked: true, basis: `${label}: ${use}. Large-building rate (1 per ${P.parkLargeGfa} m²): ${large}${large ? '' : ' (not a large building)'}. The larger count governs.` };
}

/**
 * Environmental impact assessment (EIA) information rows. Never pass or fail.
 * @param {{ type?: string, units?: { count: number, areaM2: number }[], gfa?: number, heightM?: number, rooms?: number }} [c]
 * @returns {{ text: string, tag: 'I' }[]}
 */
export function eiaFlags(c) {
  const { type, units, gfa, heightM, rooms } = c || {};
  const g = num(gfa), h = num(heightM);
  /** @type {{ text: string, tag: 'I' }[]} */
  const out = [];
  const row = (/** @type {boolean} */ hit, /** @type {string} */ why) =>
    out.push({ tag: 'I', text: hit ? `An EIA is likely required (${why}). Check with an expert.` : `No EIA trigger found (${why}). Check with an expert.` });
  if (type === 'condo' || type === 'mixed') row(unitCount(units) >= P.eiaCondoUnits || g >= P.eiaCondoGfa, `condo trigger: ${P.eiaCondoUnits} units or ${P.eiaCondoGfa.toLocaleString('en')} m²`);
  else if (type === 'office' || type === 'retail') row(h >= P.eiaHeight || g >= P.eiaGfa, `office trigger: ${P.eiaHeight} m or ${P.eiaGfa.toLocaleString('en')} m²`);
  else if (type === 'hotel') row(num(rooms) >= P.eiaHotelRooms, `hotel trigger: ${P.eiaHotelRooms} rooms`);
  out.push({ tag: 'I', text: 'Airport height limits do not apply to inner sites more than 15 km from both airports.' });
  return out;
}

/**
 * Every rule row with `applies` set for this case. Order follows the rows in the rule set.
 * High-rise rules apply when height is 23 m or more, or GFA is 10,000 m² or more (unknown counts as low-rise).
 * @param {{ buildingType: string, rowM?: number, frontageM?: number, continuous?: boolean, gfa?: number, heightM?: number, zone?: string }} ctx
 * @returns {RuleRow[]}
 */
export function applicableRules(ctx) {
  const t = ctx && ctx.buildingType;
  const high = num(ctx && ctx.heightM) >= P.hrHeight || num(ctx && ctx.gfa) >= P.xlArea;
  const never = ['R-BONUS-PUBLIC', 'R-BONUS-PARK', 'R-CORNER', 'R-PLANE-80'];
  /** @type {Record<string, boolean>} */
  const byType = {
    'R-USE-HOTEL': t === 'hotel', 'R-USE-OFFICE': t === 'office', 'R-USE-RES': t === 'condo' || t === 'mixed', 'R-USE-RETAIL': t === 'retail' || t === 'mixed',
    'R-PARK-CONDO': t === 'condo' || t === 'mixed', 'R-PARK-OFFICE': t === 'office', 'R-PARK-HOTEL': t === 'hotel',
    'R-EIA-CONDO': t === 'condo' || t === 'mixed', 'R-EIA-OFFICE': t === 'office' || t === 'retail', 'R-EIA-HOTEL': t === 'hotel',
  };
  const highOnly = ['R-SB-HR', 'R-OPEN-HR', 'R-FRONT', 'R-FRONT-STRIP', 'R-ROW-CONT', 'R-FIRELANE', 'R-WIDEN', 'R-FAR-HR'];
  const lowOnly = ['R-SB-ROAD', 'R-OPENINGS', 'R-CLEAR', 'R-OPEN-LR'];
  const z = zoneParams(ctx && ctx.zone), bonusFar = Math.round(z.far * (100 + P.bonusMaxPct)) / 100; // FAR with the full bonus (ย.10: 9.6)
  /** @type {Record<string, Partial<RuleRow>>} */
  const zoneRows = {
    'R-FAR': { value: z.far }, 'R-FAR-SPLIT': { value: z.far }, 'R-OSR': { value: z.osrPctGfa },
    'R-BONUS-TOTAL': { unit: `% of zone FAR (max). ${z.code}: ${bonusFar}` },
    'R-FAR-HR': { note: bonusFar > P.farHr ? `Binds in ${z.code}: the bonus FAR ${bonusFar} is cut to ${P.farHr} for a tall or extra-large building (the stricter rule wins).` : `Not binding in ${z.code} (${bonusFar} < ${P.farHr}).` },
  };
  const zd = zoneDef(z.code);
  for (const [id, k] of /** @type {const} */ ([['R-USE-HOTEL', 'hotel'], ['R-USE-RETAIL', 'retail'], ['R-USE-OFFICE', 'office'], ['R-USE-RES', 'condo']])) {
    const u = zd && zd.useRules[k];
    if (z.code !== 'ย.10' || !u) zoneRows[id] = u ? { value: u.note, note: `Zone ${z.code}, plan 2556 art ${u.article}.` } : { value: 'Not checked', note: `The use rules of zone ${z.code} are not read yet.` };
  }
  return RULESET.rows.map((row0) => {
    const row = { ...row0, ...zoneRows[row0.id] };
    const id = row.id;
    const applies = never.includes(id) ? false : id in byType ? byType[id] : highOnly.includes(id) ? high : lowOnly.includes(id) ? !high : true;
    return /** @type {RuleRow} */ ({ ...row, applies });
  });
}
