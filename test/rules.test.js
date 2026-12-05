// @ts-check
// FEAT-05: tests for the ย.10 rule set and rule functions. Hand calculations are in the comments.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RULESET, params, PARAM_RULE } from '../src/engine/rules/bkk-2556-y10.js';
import {
  art50Setback, lowRiseBands, highRiseBands, bonusPct, highRiseGate, openSpace,
  useConditions, parking, eiaFlags, applicableRules,
} from '../src/engine/rules/applicable.js';

const close = (/** @type {number} */ a, /** @type {number} */ b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

describe('FEAT-05 rules params (values from 03)', () => {
  it('match the legal values', () => {
    const want = {
      far: 8, farHr: 10, osrPctGfa: 4, perviousPct: 50, bonusMaxPct: 20, hrHeight: 23, xlArea: 10000, sbHr: 6,
      frontMin: 12, rowHr: 10, rowXl: 18, gfaXl: 30000, openResPct: 30, openOtherPct: 10, hotelRooms: 80,
      officeArea: 10000, useRow: 12, stationM: 500, fireLane: 6,
    };
    for (const [k, v] of Object.entries(want)) assert.equal(/** @type {any} */ (params)[k], v, k);
    assert.equal(RULESET.params, params);
    assert.equal(RULESET.id, 'bkk-2556-y10');
  });
});

describe('FEAT-05 rules data integrity', () => {
  it('every row is complete and consistent', () => {
    const ids = new Set();
    for (const r of RULESET.rows) {
      assert.ok(r.id && r.nameEn && r.instrument && r.article && 'unit' in r, r.id);
      assert.ok(['V', 'I', 'A', 'Q'].includes(r.tag), r.id);
      assert.equal(r.confidence, r.tag === 'V' ? 'Verified' : 'Provisional', r.id);
      assert.ok(!ids.has(r.id), `duplicate ${r.id}`);
      ids.add(r.id);
    }
    for (let i = 1; i <= 14; i++) assert.ok(ids.has('A-' + i), 'A-' + i);
    assert.ok(RULESET.rows.filter((r) => r.id.startsWith('A-')).every((r) => r.tag === 'A'));
  });
  it('every param maps to an existing rule', () => {
    const ids = new Set(RULESET.rows.map((r) => r.id));
    assert.deepEqual(Object.keys(PARAM_RULE).sort(), Object.keys(params).sort());
    for (const [k, id] of Object.entries(PARAM_RULE)) assert.ok(ids.has(id), `${k} -> ${id}`);
  });
});

describe('FEAT-05 rules art 50 and bands', () => {
  it('art50Setback at the band edges', () => {
    const cases = [[0, 3], [3, 1.5], [5.99, 3 - 5.99 / 2], [6, 3], [9.99, 6 - 9.99 / 2], [10, 1], [15, 1.5], [20, 2], [20.01, 2], [40, 2]];
    for (const [w, s] of cases) close(art50Setback(w), s);
    assert.equal(art50Setback(NaN), 0);
    assert.equal(art50Setback(-4), 0);
    assert.equal(art50Setback(Infinity), 0);
  });
  it('lowRiseBands: ROW 8 gives art50 = 2; ROW 15 gives 1.5', () => {
    assert.deepEqual(lowRiseBands(8), [
      { z0: 0, z1: 7.5, road: 2, neighbour: 2 }, { z0: 7.5, z1: 15, road: 2, neighbour: 3 }, { z0: 15, z1: 23, road: 2, neighbour: 3 }]);
    assert.deepEqual(lowRiseBands(15).map((b) => b.road), [1.5, 1.5, 2]); // floors: 1, 1, 2
    assert.deepEqual(lowRiseBands(NaN).map((b) => b.road), [1, 1, 2]);
  });
  it('lowRiseBands: floor 3 starts at min(9, ground + f2f)', () => {
    assert.equal(lowRiseBands(8, { groundF2f: 6, f2f: 4 })[0].z1, 9); // 10 -> capped at 9
    assert.equal(lowRiseBands(8, { groundF2f: 3.6, f2f: 3.6 })[0].z1, 7.2);
    assert.equal(lowRiseBands(8, { groundF2f: NaN, f2f: -1 })[0].z1, 7.5); // bad input -> defaults
  });
  it('highRiseBands is one 6 m band', () => {
    assert.deepEqual(highRiseBands(), [{ z0: 0, z1: Infinity, road: 6, neighbour: 6 }]);
  });
});

describe('FEAT-05 rules high-rise gate', () => {
  const base = { rowM: 12, frontageM: 15, continuous: true, gfa: 20000 };
  it('passes a good site', () => assert.deepEqual(highRiseGate(base), { allowed: true, reasons: [] }));
  it('frontage 11.99 fails, 12 passes', () => {
    assert.equal(highRiseGate({ ...base, frontageM: 11.99 }).allowed, false);
    assert.equal(highRiseGate({ ...base, frontageM: 12 }).allowed, true);
  });
  it('ROW 9.99 fails, 10 passes', () => {
    assert.equal(highRiseGate({ ...base, rowM: 9.99 }).allowed, false);
    assert.equal(highRiseGate({ ...base, rowM: 10 }).allowed, true);
  });
  it('not continuous fails with one reason', () => {
    const g = highRiseGate({ ...base, continuous: false });
    assert.equal(g.allowed, false);
    assert.equal(g.reasons.length, 1);
  });
  it('GFA 30,000 passes on ROW 12; 30,001 needs ROW 18', () => {
    assert.equal(highRiseGate({ ...base, gfa: 30000 }).allowed, true);
    assert.equal(highRiseGate({ ...base, gfa: 30001 }).allowed, false);
    assert.equal(highRiseGate({ ...base, gfa: 30001, rowM: 17.99 }).allowed, false);
    assert.equal(highRiseGate({ ...base, gfa: 30001, rowM: 18 }).allowed, true);
  });
  it('over 30,000 m2 the continuity reason names 18 m', () => {
    const g = highRiseGate({ ...base, gfa: 40000, continuous: false });
    assert.ok(g.reasons.some((x) => x.includes('18')));
  });
  it('numeric strings and unknown floor area fail', () => {
    const g = highRiseGate({ rowM: '12', frontageM: '15', continuous: true, gfa: 20000 });
    assert.equal(g.allowed, false);
    assert.deepEqual(g.reasons, ['The road width is unknown.', 'The plot side on the road is unknown.']);
    assert.deepEqual(highRiseGate({ ...base, gfa: NaN }).reasons, ['The floor area is unknown.']);
    for (const bad of [undefined, null]) assert.equal(highRiseGate(/** @type {any} */ (bad)).allowed, false);
  });
  it('bad input fails, never throws; two failures give two reasons', () => {
    assert.equal(highRiseGate({ rowM: NaN, frontageM: NaN, continuous: true, gfa: 1 }).reasons.length, 2);
  });
});

describe('FEAT-05 rules bonus', () => {
  // Site A = 1000 m²: FAR 8 x 1000 = 8000 m² base GFA; retention threshold = 1000 / 50 = 20 m³.
  it('low income alone: 100 m² -> 4 x 100 / 8000 = 5 %', () => close(bonusPct({ lowIncomeM2: 100 }, 1000).pct, 5));
  it('low income cap: 500 m² -> 25 % -> 20 %', () => {
    const b = bonusPct({ lowIncomeM2: 500 }, 1000);
    assert.equal(b.pct, 20);
    assert.equal(b.capped, true);
  });
  it('retention: 20 m³ -> 5 %, 40 m³ -> 10 %, 19.9 m³ -> 0', () => {
    close(bonusPct({ retentionM3: 20 }, 1000).pct, 5);
    close(bonusPct({ retentionM3: 40 }, 1000).pct, 10);
    assert.equal(bonusPct({ retentionM3: 19.9 }, 1000).pct, 0);
  });
  it('green level outside 1 to 4 or not whole gives 0', () => {
    for (const g of [5, 9, -1, 2.5, NaN]) assert.equal(bonusPct({ greenLevel: g }, 1000).pct, 0, String(g));
  });
  it('green levels 1 to 4 -> 5/10/15/20', () => {
    assert.deepEqual([1, 2, 3, 4].map((g) => bonusPct({ greenLevel: g }, 1000).pct), [5, 10, 15, 20]);
    assert.equal(bonusPct({ greenLevel: 0 }, 1000).pct, 0);
  });
  it('combined 5 + 10 + 15 = 30 -> capped 20', () => {
    const b = bonusPct({ lowIncomeM2: 100, retentionM3: 40, greenLevel: 3 }, 1000);
    assert.equal(b.pct, 20);
    assert.equal(b.capped, true);
    close(b.parts.green, 15);
  });
  it('empty or bad input gives 0', () => {
    assert.equal(bonusPct({}, 1000).pct, 0);
    assert.equal(bonusPct({ lowIncomeM2: 100, retentionM3: 99 }, NaN).pct, 0);
  });
});

describe('FEAT-05 rules open space', () => {
  // Condo A = 1000: site term 30 % = 300. GFA term 4 % x GFA.
  it('condo, small GFA 7000: 300 vs 280 -> site share governs', () => {
    const o = openSpace('condo', 1000, 7000);
    assert.deepEqual([o.requiredM2, o.fromGfa, o.pctOfSite, o.perviousMinM2], [300, false, 30, 150]);
  });
  it('condo, large GFA 8000: 300 vs 320 -> GFA governs', () => {
    const o = openSpace('condo', 1000, 8000);
    assert.deepEqual([o.requiredM2, o.fromGfa, o.pctOfSite, o.perviousMinM2], [320, true, 32, 160]);
  });
  it('office A = 1000: GFA 2000 -> max(100, 80) = 100; GFA 8000 -> max(100, 320) = 320', () => {
    assert.equal(openSpace('office', 1000, 2000).requiredM2, 100);
    assert.equal(openSpace('hotel', 1000, 8000).requiredM2, 320);
  });
  it('bad input gives zeros', () => assert.equal(openSpace('condo', NaN, NaN).requiredM2, 0));
});

describe('FEAT-05 rules use conditions', () => {
  it('condo: info row only', () => assert.deepEqual(useConditions({ type: 'condo' }).map((c) => [c.ruleId, c.pass]), [['R-USE-RES', 'info']]));
  it('hotel 80 rooms: no condition; 81 rooms on ROW 11.99 and no station: fails and says unknown', () => {
    assert.equal(useConditions({ type: 'hotel', rooms: 80, rowM: 5 })[0].pass, true);
    const c = useConditions({ type: 'hotel', rooms: 81, rowM: 11.99 })[0];
    assert.equal(c.pass, false);
    assert.match(c.text, /unknown/);
  });
  it('hotel 120 rooms: ROW 12 passes; ROW 8 + station 500 m passes; station 501 m fails', () => {
    assert.equal(useConditions({ type: 'hotel', rooms: 120, rowM: 12 })[0].pass, true);
    assert.equal(useConditions({ type: 'hotel', rooms: 120, rowM: 8, nearStationM: 500 })[0].pass, true);
    assert.equal(useConditions({ type: 'hotel', rooms: 120, rowM: 8, nearStationM: 501 })[0].pass, false);
  });
  it('office 10,000 m2 no condition; 10,001 m2 needs ROW 12 or station', () => {
    assert.equal(useConditions({ type: 'office', gfa: 10000, rowM: 6 })[0].pass, true);
    assert.equal(useConditions({ type: 'office', gfa: 10001, rowM: 6 })[0].pass, false);
    assert.equal(useConditions({ type: 'office', gfa: 10001, rowM: 12 })[0].pass, true);
  });
});

describe('FEAT-05 rules parking', () => {
  it('condo 20,000 m2, 400 units of 50 m2: per-unit rate off; large 20000/120 = 166.67 -> 167', () =>
    assert.equal(parking({ type: 'condo', gfa: 20000, units: [{ count: 400, areaM2: 50 }] }).required, 167));
  it('condo 20,000 m2, 200 units of 70 m2: max(200, 167) = 200', () =>
    assert.equal(parking({ type: 'condo', gfa: 20000, units: [{ count: 200, areaM2: 70 }] }).required, 200));
  it('condo 1,500 m2, 20 units of 70 m2: not large -> 20', () =>
    assert.equal(parking({ type: 'condo', gfa: 1500, units: [{ count: 20, areaM2: 70 }] }).required, 20));
  it('large by height: 1,500 m2, 16 m high -> ceil(1500/120) = 13 beats 10 units', () =>
    assert.equal(parking({ type: 'condo', gfa: 1500, units: [{ count: 10, areaM2: 70 }], heightM: 16 }).required, 13));
  it('condo counts only units that are each 60 m2 or more (art 84(3))', () => {
    // 100 x 40 m2 (no rate) + 50 x 60 m2 (50) + 30 x 100 m2 (30) = 80; GFA 5,000 large: ceil(41.67) = 42; max 80
    const units = [{ count: 100, areaM2: 40 }, { count: 50, areaM2: 60 }, { count: 30, areaM2: 100 }];
    assert.equal(parking({ type: 'condo', gfa: 5000, units }).required, 80);
    assert.equal(parking({ type: 'condo', gfa: 5000, units: [{ count: 100, areaM2: 59.99 }] }).required, 42);
  });
  it('office 6,000 m2: 6000/60 = 100 vs 6000/120 = 50 -> 100', () =>
    assert.equal(parking({ type: 'office', gfa: 6000 }).required, 100));
  it('hotel: 100 rooms = 10 + 14 = 24; 120 rooms = 24 + 2 = 26; 20 rooms = 10 (gfa 1000, not large)', () => {
    assert.equal(parking({ type: 'hotel', gfa: 1000, rooms: 100 }).required, 24);
    assert.equal(parking({ type: 'hotel', gfa: 1000, rooms: 120 }).required, 26);
    assert.equal(parking({ type: 'hotel', gfa: 1000, rooms: 20 }).required, 10);
  });
  it('hotel 120 rooms, 6,000 m2: large 50 beats 26', () =>
    assert.equal(parking({ type: 'hotel', gfa: 6000, rooms: 120 }).required, 50));
  it('unknown type and bad input are safe', () => {
    assert.equal(parking({ type: 'x' }).required, 0);
    assert.equal(parking({ type: 'condo', gfa: NaN, units: [{ count: NaN, areaM2: 70 }] }).required, 0);
  });
});

describe('FEAT-05 rules EIA and applicable rows', () => {
  it('EIA condo: 80 units flags; 79 units and 3,999 m2 does not; airport row always last', () => {
    assert.match(eiaFlags({ type: 'condo', units: [{ count: 80, areaM2: 30 }], gfa: 100 })[0].text, /likely required/);
    assert.match(eiaFlags({ type: 'condo', units: [{ count: 79, areaM2: 30 }], gfa: 3999 })[0].text, /No EIA trigger/);
    assert.equal(eiaFlags({ type: 'office' }).length, 2);
    assert.ok(eiaFlags({ type: 'office', heightM: 23 })[0].text.includes('likely'));
  });
  it('object functions accept undefined and null', () => {
    for (const bad of [undefined, null]) {
      assert.doesNotThrow(() => { useConditions(/** @type {any} */ (bad)); parking(/** @type {any} */ (bad)); eiaFlags(/** @type {any} */ (bad)); applicableRules(/** @type {any} */ (bad)); });
    }
  });
  it('office text uses "An office"', () => assert.match(useConditions({ type: 'office', gfa: 20000, rowM: 5 })[0].text, /^An office/));
  it('rule set is frozen', () => {
    assert.ok(Object.isFrozen(params) && Object.isFrozen(PARAM_RULE) && Object.isFrozen(RULESET.rows) && Object.isFrozen(RULESET.rows[0]));
    assert.equal(RULESET.rows.find((r) => r.id === 'R-WIDEN')?.nameTh, '');
    assert.equal(RULESET.rows.find((r) => r.id === 'R-BONUS-PUBLIC')?.nameTh, '');
  });
  it('applicableRules: keeps order, marks regime and type', () => {
    const low = applicableRules({ buildingType: 'condo', rowM: 12, gfa: 5000, heightM: 20 });
    const high = applicableRules({ buildingType: 'office', rowM: 12, gfa: 12000, heightM: 30 });
    assert.deepEqual(low.map((r) => r.id), RULESET.rows.map((r) => r.id));
    const get = (/** @type {any[]} */ rows, /** @type {string} */ id) => rows.find((r) => r.id === id).applies;
    assert.equal(get(low, 'R-SB-ROAD'), true);
    assert.equal(get(low, 'R-SB-HR'), false);
    assert.equal(get(high, 'R-SB-HR'), true);
    assert.equal(get(high, 'R-SB-ROAD'), false);
    assert.equal(get(low, 'R-USE-RES'), true);
    assert.equal(get(high, 'R-USE-RES'), false);
    assert.equal(get(high, 'R-USE-OFFICE'), true);
    assert.equal(get(low, 'R-BONUS-PUBLIC'), false);
    assert.equal(get(low, 'A-1'), true);
    assert.equal(applicableRules(/** @type {any} */ (null)).length, RULESET.rows.length);
  });
});
