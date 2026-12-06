// @ts-check
// FEAT-05: Bangkok zone ย.10 rule set as data (plan 2556, MR33, BMA ordinance 2544). Source: 03-regulations-and-sources.md.
/** @typedef {import('../types').RuleRow} RuleRow */
import { ZONE_DEFS, zoneDef } from './zones.js';

// Numbers only. Each key maps to one rule id in PARAM_RULE.
export const params = Object.freeze({
  far: 8, farHr: 10, osrPctGfa: 4, perviousPct: 50, bonusMaxPct: 20,
  lowIncomeMult: 4, retentionM2PerM3: 50, retentionPctPerUnit: 5, greenStepPct: 5,
  hrHeight: 23, xlArea: 10000, sbHr: 6, frontMin: 12, rowHr: 10, rowXl: 18, gfaXl: 30000,
  fireLane: 6, openResPct: 30, openOtherPct: 10,
  hotelRooms: 80, officeArea: 10000, useRow: 12, stationM: 500,
  sbCentreSmall: 3, sbCentreMid: 6, rowSmall: 6, rowMid: 10, rowWide: 20, sbWide: 2, sbDiv: 10,
  openingsH: 9, openingsNear: 2, openingsFar: 3, clearH: 15, clearLow: 1, clearHigh: 2,
  largeArea: 2000, largeH: 15, largeHArea: 1000,
  parkUnitM2: 60, parkLargeGfa: 120, parkOfficeGfa: 60,
  hotelFirstRooms: 30, hotelFirstCars: 10, hotelPer: 5, hotelTier: 100, hotelPerTier: 10,
  eiaCondoUnits: 80, eiaCondoGfa: 4000, eiaHeight: 23, eiaGfa: 10000, eiaHotelRooms: 80,
});

// FEAT-17, FEAT-23: zone presets, driven by ZONE_DEFS. Only FAR and OSR differ by zone. Plan 2556 arts 8-33; setbacks, MR33 and building law are city-wide.
/** @type {Readonly<Record<string, {far: number, osrPctGfa: number}>>} */
export const ZONES = Object.freeze(Object.fromEntries(ZONE_DEFS.filter((z) => z.far != null && z.osrPctGfa != null)
  .map((z) => [z.code, Object.freeze({ far: /** @type {number} */ (z.far), osrPctGfa: /** @type {number} */ (z.osrPctGfa) })])));

/** FAR and OSR for a zone code (full BMA codes and Thai digits accepted). A missing code gives ย.10 quietly; an unknown
 * code gives ย.10 and `known: false`. `status` is the zone status; an unsupported zone is `known` but compute() refuses it.
 * @param {unknown} code @returns {{ code: string, far: number, osrPctGfa: number, known: boolean, status: 'supported'|'preview'|'unsupported' }} */
export function zoneParams(code) {
  const d = zoneDef(code), hit = !!d && Object.hasOwn(ZONES, d.code);
  const k = hit ? /** @type {string} */ (d?.code) : 'ย.10';
  return { code: k, ...ZONES[k], known: hit || code == null, status: hit ? /** @type {any} */ (d).status : 'supported' };
}

/** @type {Record<keyof typeof params, string>} */
export const PARAM_RULE = Object.freeze({
  far: 'R-FAR', farHr: 'R-FAR-HR', osrPctGfa: 'R-OSR', perviousPct: 'R-PERV', bonusMaxPct: 'R-BONUS-TOTAL',
  lowIncomeMult: 'R-BONUS-LOWINC', retentionM2PerM3: 'R-BONUS-WATER', retentionPctPerUnit: 'R-BONUS-WATER',
  greenStepPct: 'R-BONUS-GREEN',
  hrHeight: 'R-HR-DEF', xlArea: 'R-XL-DEF', sbHr: 'R-SB-HR', frontMin: 'R-FRONT', rowHr: 'R-FRONT', rowXl: 'R-FRONT',
  gfaXl: 'R-FRONT', fireLane: 'R-FIRELANE', openResPct: 'R-OPEN-HR', openOtherPct: 'R-OPEN-HR',
  hotelRooms: 'R-USE-HOTEL', officeArea: 'R-USE-OFFICE', useRow: 'R-USE-HOTEL', stationM: 'R-USE-HOTEL',
  sbCentreSmall: 'R-SB-ROAD', sbCentreMid: 'R-SB-ROAD', rowSmall: 'R-SB-ROAD', rowMid: 'R-SB-ROAD',
  rowWide: 'R-SB-ROAD', sbWide: 'R-SB-ROAD', sbDiv: 'R-SB-ROAD',
  openingsH: 'R-OPENINGS', openingsNear: 'R-OPENINGS', openingsFar: 'R-OPENINGS',
  clearH: 'R-CLEAR', clearLow: 'R-CLEAR', clearHigh: 'R-CLEAR',
  largeArea: 'R-LARGE-DEF', largeH: 'R-LARGE-DEF', largeHArea: 'R-LARGE-DEF',
  parkUnitM2: 'R-PARK-CONDO', parkLargeGfa: 'R-PARK-LARGE', parkOfficeGfa: 'R-PARK-OFFICE',
  hotelFirstRooms: 'R-PARK-HOTEL', hotelFirstCars: 'R-PARK-HOTEL', hotelPer: 'R-PARK-HOTEL',
  hotelTier: 'R-PARK-HOTEL', hotelPerTier: 'R-PARK-HOTEL',
  eiaCondoUnits: 'R-EIA-CONDO', eiaCondoGfa: 'R-EIA-CONDO', eiaHeight: 'R-EIA-OFFICE', eiaGfa: 'R-EIA-OFFICE',
  eiaHotelRooms: 'R-EIA-HOTEL',
});

const P = params;
const L1 = 'City plan 2556 (L-1)', L2 = 'MR33 (L-2)', L3 = 'BMA ordinance 2544 (L-3)', L4 = 'MONRE EIA (L-4)', AS = 'Engine assumption';
const U1 = 'https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf';
const U2 = 'https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf';
const U3 = 'https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf';
const U4 = 'https://bmc.go.th/wp-content/uploads/2020/06/48_2562.pdf';

/** Build one row. Confidence follows the tag: V is Verified; I, A, Q are Provisional. */
const r = (/** @type {string} */ id, /** @type {string} */ nameEn, /** @type {string} */ nameTh, /** @type {number|string} */ value,
  /** @type {string} */ unit, /** @type {string} */ instrument, /** @type {string} */ article,
  /** @type {'V'|'I'|'A'|'Q'} */ tag, /** @type {string} */ note = '', /** @type {string} */ url = '') =>
  Object.freeze({ id, nameEn, nameTh, value, unit, instrument, article, tag, confidence: /** @type {'Verified'|'Provisional'} */ (tag === 'V' ? 'Verified' : 'Provisional'), note, url });

const a = (/** @type {string} */ id, /** @type {string} */ nameEn, /** @type {string} */ text, /** @type {string} */ note) =>
  r(id, nameEn, '', text, '', AS, id, 'A', note);

export const RULESET = Object.freeze({
  id: 'bkk-2556-y10', version: '1',
  plan: 'Ministerial Regulation enforcing the Bangkok Comprehensive Plan B.E. 2556 (Gazette vol 130 part 41 ก, 16 May 2013)',
  zone: 'ย.10',
  params,
  rows: Object.freeze([
    // FAR
    r('R-DEF', 'FAR and OSR definitions', '', 'FAR = all floor area ÷ site area. OSR = open space ÷ total floor area', '', L1, '4', 'V', '', U1),
    r('R-FAR', 'Floor area ratio (FAR)', '', P.far, ': 1 (max)', L1, '17 para 3 (1)', 'V', '', U1),
    r('R-FAR-SPLIT', 'Split parcels share one FAR', '', P.far, ': 1 (max, all parts together)', L1, '17 para 3 (1)', 'V', 'Show as a note.', U1),
    // open space
    r('R-OSR', 'Open space ratio (OSR)', '', P.osrPctGfa, '% of total floor area (min)', L1, '17 para 3 (2)', 'V', 'Never below the building-law minimum.', U1),
    r('R-PERV', 'Pervious planted share of open space', '', P.perviousPct, '% of open space (min)', L1, '17 para 3 (2)', 'Q', 'Text is verified. Basis is open (Q-3): engine uses open space provided (D-29).', U1),
    r('R-OPEN-DEF', 'Open space (definition)', 'ที่ว่าง', 'Free of roof or structure. Ponds, pools, outdoor parking allowed. Structures up to 1.20 m high with nothing above count', '', L2, '1', 'V', '', U2),
    r('R-OPEN-LR', 'Open space, ordinary buildings', '', P.openResPct, '% of site (residential; 10 % other, 30 % if any residential)', L3, '52(1),(2)', 'V', '', U3),
    r('R-OPEN-HR', 'Open space, high-rise or extra-large', '', P.openResPct, '% of site (residential or mixed with residential; 10 % other)', L2, '6', 'V', '', U2),
    // setbacks
    r('R-ROW-DEF', 'Right-of-way (ROW) width', 'เขตทาง', 'Full width between land lines (carriageway, footpath, planting strip, ditch)', '', L3, '5(4)', 'V', '', U3),
    r('R-SB-ROAD', 'Road setback, ordinary buildings', '', 'ROW < 6 m: 3 m from centreline. Over 2 floors or 8 m: ROW < 10 m: 6 m from centreline; 10 to 20 m: ROW ÷ 10 from road line; over 20 m: 2 m from road line', 'm', L3, '50', 'V', 'Para 1 (road under 6 m: 3 m from centreline) and para 2 (road 6 m or wider) are separate, so the setback jumps at ROW 6 m. Engine assumes the centreline is at ROW ÷ 2 (A-2).', U3),
    r('R-SB-HR', 'Setback, high-rise or extra-large', '', P.sbHr, 'm (min, all sides, all levels, above and below ground)', L2, '4', 'V', 'Foundations excluded.', U2),
    r('R-OPENINGS', 'Openings facing neighbour land', '', 'Floor 2 and below, or up to 9 m: 2 m. Above: 3 m', 'm (min)', L3, '54', 'V', '', U3),
    r('R-CLEAR', 'Clear space all round', '', 'Up to 15 m high: 1 m. Over 15 m: 2 m', 'm (min)', L3, '55', 'V', '', U3),
    r('R-CORNER', 'Corner cut', '', 4, 'm (road 3 to 8 m wide, corner angle < 135 degrees)', L3, '51', 'V', 'Not modelled in P1.', U3),
    // plane
    r('R-HEIGHT-DEF', 'Height for the road rule', 'ส่วนสูงของอาคาร', 'Vertical, from road level to the highest part of the building', '', L3, '5(7)', 'V', '', U3),
    r('R-PLANE', 'Height limit from the road', '', 2, 'x horizontal distance to the opposite road line', L3, '49 para 1', 'Q', 'Text is verified. "Nearest road" reading is open (Q-6). Corner plot (two roads): each road has its own plane and the stricter one wins (Inferred).', U3),
    r('R-PLANE-80', 'Road 80 m or wider within 100 m', '', 'Use that road width', '', L3, '49 para 2', 'V', 'Not modelled (A).', U3),
    // regime
    r('R-HR-DEF', 'High-rise building', 'อาคารสูง', P.hrHeight, 'm (min, ground to roof deck)', L2, '1', 'V', '', U2),
    r('R-XL-DEF', 'Extra-large building', 'ขนาดใหญ่พิเศษ', P.xlArea, 'm² (one building, or any single floor)', L2, '1', 'V', '', U2),
    r('R-FA-DEF', 'Floor area (definition)', '', 'Inside outer beams or walls. Includes verandas and balconies. Excludes roof deck and stairs above the roof', '', L2, '1', 'V', '', U2),
    r('R-SITE-DEF', 'Building site (definition)', '', 'Land in the permit application: one or more contiguous title deeds', '', L2, '1', 'V', '', U2),
    r('R-FRONT', 'Frontage on a wide public road', '', `${P.frontMin} m plot side on a road ROW ≥ ${P.rowHr} m (≥ ${P.rowXl} m if GFA > ${P.gfaXl} m²), continuous to another road of the same width`, '', L2, '2', 'V', '', U2),
    r('R-FRONT-STRIP', 'Frontage strip clear for fire engines', '', 'The 12 m strip runs clear to the building', '', L2, '2 para 3', 'V', '', U2),
    r('R-ROW-CONT', 'ROW at every point to the junction', '', P.rowHr, 'm (min, at every point)', 'BMA council report 48/2562', 'quoted court case (Soi Ruedee)', 'V', 'Verified as quoted.', U4),
    r('R-FIRELANE', 'Fire-engine road', '', P.fireLane, 'm (min surface width, uncovered, around the building)', L2, '3', 'Q', 'Text is verified. Layout is open (Q-5): full ring inside the setback, not pervious (D-29).', U2),
    r('R-WIDEN', 'Road-widening line', '', 'Measure the road width from the widening line', '', L2, '3 para 3', 'V', '', U2),
    r('R-FAR-HR', 'FAR cap, high-rise or extra-large', '', P.farHr, ': 1 (max, all buildings on the site)', L2, '5', 'V', 'Not binding in ย.10 (9.6 < 10).', U2),
    // use
    r('R-USE-HOTEL', 'Hotel over 80 rooms', '', `Only on ROW ≥ ${P.useRow} m, or within ${P.stationM} m of a mass-transit station`, '', L1, '17 para 2 (8)', 'V', 'Station distance: A-9, Q-8.', U1),
    r('R-USE-RETAIL', 'Commerce over 5,000 m²', '', 'Up to 10,000 m²: ROW ≥ 12 m or 500 m from a station. Over 10,000 m²: ROW ≥ 16 m or 500 m', '', L1, '17 para 2 (9)', 'V', 'Plan counts operating area; the engine uses floor area (A, conservative).', U1),
    r('R-USE-OFFICE', 'Office over 10,000 m²', '', `Only on ROW ≥ ${P.useRow} m, or within ${P.stationM} m of a mass-transit station`, '', L1, '17 para 2 (10)', 'V', '', U1),
    r('R-USE-RES', 'Residential and condominium', '', 'Not in the prohibited list. No plan height limit', '', L1, '17', 'V', '', U1),
    // bonus
    r('R-BONUS-TOTAL', 'All FAR bonuses together', '', P.bonusMaxPct, '% of zone FAR (max). ย.10: 9.6', L1, '57', 'V', '', U1),
    r('R-BONUS-LOWINC', 'Bonus: low-income housing', '', P.bonusMaxPct, '% (max). Extra GFA ≤ 4 x that housing area', L1, '52', 'V', 'Below-market means 20 % or more under the project average price.', U1),
    r('R-BONUS-PUBLIC', 'Bonus: public open space', '', P.bonusMaxPct, '% (max). Extra GFA ≤ 5 x that area', L1, '53', 'Q', 'Only for public buildings in ย.8 to ย.10. Condo status open (Q-4): not offered (D-08).', U1),
    r('R-BONUS-PARK', 'Bonus: public car park near stations', '', P.bonusMaxPct, '% (max). ≤ 30 m² per extra space', L1, '54', 'V', 'Not offered.', U1),
    r('R-BONUS-WATER', 'Bonus: rain retention', '', '1 m³ per 50 m² of site gives 5 %. More volume gives more, up to 20 %', '', L1, '55', 'A', 'Text is verified. Proportional formula is ours: min(20, 5 x V ÷ (A ÷ 50)).', U1),
    r('R-BONUS-GREEN', 'Bonus: green building certificate', '', 'Level 1 to 4 gives 5, 10, 15, 20', '%', L1, '56', 'V', 'TGBI or an approved equal.', U1),
    // parking
    r('R-LARGE-DEF', 'Large building', '', '> 2,000 m², or height ≥ 15 m and > 1,000 m²', '', L3, '5(101)', 'V', '', U3),
    r('R-PARK-CONDO', 'Parking, condominium', '', '1 space per unit when each unit is ≥ 60 m²', '', L3, '83(3), 84(3)', 'I', 'Text is verified. The 60 m² trigger reading is inferred.', U3),
    r('R-PARK-LARGE', 'Parking, large building', '', '1 space per 120 m², or the sum of the per-use rates. The larger count governs', '', L3, '84(16), 85', 'V', '', U3),
    r('R-PARK-OFFICE', 'Parking, office', '', '1 space per 60 m²', '', L3, '84(6)', 'V', 'Full GFA used. Art 84(6) exclusions (toilets, lifts, vaults) are ignored: conservative.', U3),
    r('R-PARK-HOTEL', 'Parking, hotel', '', 'Up to 100 rooms: 10 for the first 30 + 1 per 5 more. Over 100: add 1 per 10 above 100', '', L3, '84(2)', 'V', '', U3),
    // EIA (information)
    r('R-EIA-CONDO', 'EIA flag, condominium', '', '≥ 80 units or ≥ 4,000 m²', '', L4, '2023 notification (row text not read)', 'I', 'Information only.'),
    r('R-EIA-OFFICE', 'EIA flag, office and retail high-rise', '', '≥ 23 m or ≥ 10,000 m² (since 1 Aug 2025)', '', L4, 'item 27 (draft text read)', 'I', 'Information only.'),
    r('R-EIA-HOTEL', 'EIA flag, hotel', '', '≥ 80 rooms', '', L4, 'not read', 'I', 'Information only.'),
    r('R-EIA-AIRPORT', 'Airport height surfaces', '', 'Not applicable to inner ย.10 sites (more than 15 km from both airports)', '', L4, 'not read', 'I', 'Information only.'),
    // assumptions
    a('A-1', 'Flat site', 'Site ground = road level', 'Bangkok relief is about 1 to 2 m. No terrain data.'),
    a('A-2', 'Road centreline', 'Plot line on a road edge is the road boundary. Centreline at ROW ÷ 2', 'Needed for art 50 "from centreline".'),
    a('A-3', 'Far road line', 'Far road line = frontage edge line moved out by ROW', 'Roads are straight at plot scale.'),
    a('A-4', 'Openings on all walls', 'Every wall has openings, so art 54 applies on all neighbour edges', 'Conservative.'),
    a('A-5', 'Parapet height', 'Parapet of 1.2 m counts for art 49. It does not count for the 23 m test', 'Two height definitions (5(7) and MR33 art 1).'),
    a('A-6', 'Floor heights', 'Floor to floor 3.0 m (residential), 3.6 m (office), ground floor 4.5 m', 'Industry norm.'),
    a('A-7', 'Basement and parking in FAR', 'Basements excluded from FAR. Above-ground parking counted. User toggle', 'Plan text is silent (Q-7).'),
    a('A-8', 'Basement footprint', 'Basement stays inside the 6 m setback (high-rise) and not under the required pervious area', 'MR33 art 4 and R-PERV.'),
    a('A-9', 'Station distance', '500 m is measured from the BMA station point', 'Gazette says "around the station" (Q-8).'),
    a('A-10', 'ROW is user input', 'ROW is entered by the user. Prefill: 3.25 m per lane + 2 x 2 m footpath, marked "assumed"', 'No ROW in OSM or BMA layers.'),
    a('A-11', 'Fire lane', 'Fire lane fits inside the 6 m setback ring and counts as open space, not pervious', 'R-FIRELANE and R-PERV (Q-5).'),
    a('A-12', 'One building', 'One building per design. No split into two buildings under 10,000 m²', 'Keeps the regime logic clear.'),
    a('A-13', 'Art 54 openings reading', 'Art 54: 3 m from floor 3 or above 9 m, whichever is lower (safe reading)', 'Sources give both triggers (floor and height).'),
    a('A-14', 'Hotel is non-residential', 'Hotel counts as non-residential: open space 10 % of site (sources silent)', 'Serviced apartments would need 30 %.'),
  ]),
});
