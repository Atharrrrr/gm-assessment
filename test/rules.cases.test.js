// @ts-check
// FEAT-05: table-driven cases for the ย.10 rule functions. Each row has its hand value from the rule text (temp/production-planning/03 §2).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RULESET } from '../src/engine/rules/bkk-2556-y10.js';
import {
  art50Setback, lowRiseBands, highRiseBands, bonusPct, highRiseGate, openSpace,
  useConditions, parking, eiaFlags, applicableRules,
} from '../src/engine/rules/applicable.js';

const close = (/** @type {number} */ a, /** @type {number} */ b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
const any = (/** @type {unknown} */ v) => /** @type {any} */ (v);
const JUNK = [NaN, -5, undefined, {}, 'abc', '8', null, Infinity];

describe('FEAT-05 cases: art 50 road setback (ROW in m)', () => {
  // [ROW, expected setback from plot line, hand calculation]
  const rows = [
    [0, 3, 'ROW < 6: 3 - 0 / 2 = 3'],
    [4, 1, 'ROW < 6: 3 - 4 / 2 = 1'],
    [5.99, 0.005, 'ROW < 6: 3 - 5.99 / 2 = 0.005'],
    [6, 3, '6 <= ROW < 10: 6 - 6 / 2 = 3'],
    [8, 2, '6 - 8 / 2 = 2 (condo soi case)'],
    [9.99, 1.005, '6 - 9.99 / 2 = 1.005'],
    [10, 1, '10 <= ROW <= 20: 10 / 10 = 1'],
    [15, 1.5, '15 / 10 = 1.5'],
    [20, 2, '20 / 10 = 2 (top of band)'],
    [20.01, 2, 'ROW > 20: 2'],
    [30, 2, 'ROW > 20: 2 (Sukhumvit case)'],
  ];
  for (const [row, want, why] of rows) {
    it(`ROW ${row} m gives ${want} m (${why})`, () => close(art50Setback(row), want));
  }
  it('junk ROW gives 0 and does not throw', () => {
    for (const j of JUNK) assert.equal(art50Setback(any(j)), 0, String(j));
  });
  it('negative ROW gives 0 (never below 0)', () => {
    // Rule: never < 0. Code returns 0 for input < 0.
    assert.equal(art50Setback(-5), 0);
  });
});

describe('FEAT-05 cases: low-rise bands', () => {
  // Scenario ROW 8: art 50 = 2. Clear space 1 m to 15 m, 2 m above. Openings 2 m below floor 3 (7.5 m with A-6 heights: 4.5 + 3.0), 3 m above (A-13).
  const shape = (/** @type {number} */ row) => lowRiseBands(row).map((b) => [b.z0, b.z1, b.road, b.neighbour]);
  it('ROW 8: road 2 m at all heights; neighbour 2 / 3 / 3 m', () => {
    // road = max(2, clear); band 1 max(2,1)=2, band 2 max(2,1)=2, band 3 max(2,2)=2
    assert.deepEqual(shape(8), [[0, 7.5, 2, 2], [7.5, 15, 2, 3], [15, 23, 2, 3]]);
  });
  it('ROW 5.99: road 1 m low, 2 m high (art 50 is tiny, clear space rules the minimum)', () => {
    // art 50 = 0.005. road band 1 = max(0.005, 1) = 1; band 3 = max(0.005, 2) = 2
    assert.deepEqual(shape(5.99), [[0, 7.5, 1, 2], [7.5, 15, 1, 3], [15, 23, 2, 3]]);
  });
  it('ROW 10: art 50 = 1; road 1 / 1 / 2 m', () => {
    assert.deepEqual(shape(10), [[0, 7.5, 1, 2], [7.5, 15, 1, 3], [15, 23, 2, 3]]);
  });
  it('ROW 30: art 50 = 2; road 2 m at all heights', () => {
    assert.deepEqual(shape(30), [[0, 7.5, 2, 2], [7.5, 15, 2, 3], [15, 23, 2, 3]]);
  });
});

describe('FEAT-05 cases: high-rise band', () => {
  it('one band, 6 m on every edge at all heights', () => {
    // MR33 art 4: outer edge >= 6 m from neighbour land and from public road.
    const b = highRiseBands();
    assert.equal(b.length, 1);
    assert.equal(b[0].z0, 0);
    assert.equal(b[0].z1, Infinity);
    assert.equal(b[0].road, 6);
    assert.equal(b[0].neighbour, 6);
  });
});

describe('FEAT-05 cases: FAR bonus (site 2,000 m² unless stated; need 40 m³ of retention)', () => {
  // [bonus input, site m², expected total %, hand calculation]
  const rows = [
    [{}, 2000, 0, 'no bonus'],
    [{ retentionM3: 39.9 }, 2000, 0, 'below threshold 40 m³: 0'],
    [{ retentionM3: 40 }, 2000, 5, 'threshold: 5 %'],
    [{ retentionM3: 80 }, 2000, 10, '80 / 40 x 5 = 10 %'],
    [{ retentionM3: 150 }, 5000, 7.5, 'need 100 m³; 5 x 150 / 100 = 7.5 %'],
    [{ retentionM3: 200 }, 2000, 20, '5 x 200 / 40 = 25, capped at 20'],
    [{ greenLevel: 1 }, 2000, 5, 'green level 1: 5 %'],
    [{ greenLevel: 2 }, 2000, 10, 'green level 2: 10 %'],
    [{ greenLevel: 3 }, 2000, 15, 'green level 3: 15 %'],
    [{ greenLevel: 4 }, 2000, 20, 'green level 4: 20 %'],
    [{ greenLevel: 0 }, 2000, 0, 'no certificate: 0'],
    [{ greenLevel: 0.9 }, 2000, 0, 'floor(0.9) = 0: no level'],
    [{ lowIncomeM2: 100 }, 2000, 2.5, 'extra GFA 4 x 100 = 400 m²; 400 / (8 x 2000) = 2.5 %'],
    [{ lowIncomeM2: 1000 }, 2000, 20, '4 x 1000 / 16,000 = 25, capped at 20'],
    [{ lowIncomeM2: 100, retentionM3: 40, greenLevel: 1 }, 2000, 12.5, '2.5 + 5 + 5 = 12.5'],
    [{ greenLevel: 4, retentionM3: 40 }, 2000, 20, '20 + 5 = 25, capped at 20'],
    [{ greenLevel: 4, lowIncomeM2: 100 }, 2000, 20, '20 + 2.5 = 22.5, capped at 20'],
    [{ retentionM3: 40 }, 0, 0, 'site 0: no retention (guard)'],
    [{ lowIncomeM2: 100 }, 0, 0, 'site 0: no low-income bonus (guard)'],
  ];
  for (const [bonus, site, want, why] of rows) {
    it(`${JSON.stringify(bonus)} on ${site} m² gives ${want} % (${why})`, () => {
      close(bonusPct(bonus, site).pct, want);
    });
  }
  it('capped flag is set only when the raw sum is above 20', () => {
    assert.equal(bonusPct({ retentionM3: 200 }, 2000).capped, true);
    assert.equal(bonusPct({ greenLevel: 4 }, 2000).capped, false); // 20 is not above 20
  });
  it('junk bonus values count as 0', () => {
    for (const b of [{ greenLevel: NaN }, { retentionM3: -5 }, { greenLevel: '2' }, undefined, null]) {
      assert.equal(bonusPct(any(b), 2000).pct, 0, JSON.stringify(b));
    }
    assert.equal(bonusPct({ retentionM3: 40 }, NaN).pct, 0);
  });
});

describe('FEAT-05 cases: high-rise gate (MR33 art 2)', () => {
  const base = { rowM: 10, frontageM: 12, continuous: true, gfa: 20000 };
  // [overrides, allowed, hand calculation]
  const rows = [
    [{}, true, 'ROW 10, frontage 12, continuous, GFA 20,000: all pass'],
    [{ rowM: 9.99 }, false, 'ROW 9.99 < 10'],
    [{ rowM: 10 }, true, 'ROW 10 >= 10'],
    [{ frontageM: 11.99 }, false, 'frontage 11.99 < 12'],
    [{ frontageM: 12 }, true, 'frontage 12 >= 12'],
    [{ continuous: false }, false, 'road not continuous to a 10 m road'],
    [{ gfa: 29999, rowM: 17.99 }, true, 'GFA 29,999 is not above 30,000: ROW 10 rule only'],
    [{ gfa: 30000, rowM: 17.99 }, true, 'GFA 30,000 is not above 30,000'],
    [{ gfa: 30001, rowM: 17.99 }, false, 'GFA 30,001 > 30,000 needs ROW 18; 17.99 fails'],
    [{ gfa: 30001, rowM: 18 }, true, 'GFA 30,001 with ROW 18: pass'],
    [{ gfa: 30000, rowM: 10 }, true, 'GFA 30,000, ROW 10: pass'],
    [{ gfa: 30001, rowM: 10 }, false, 'GFA 30,001, ROW 10: fails the 18 m rule'],
  ];
  for (const [over, want, why] of rows) {
    it(`${why} -> allowed ${want}`, () => {
      assert.equal(highRiseGate({ ...base, ...over }).allowed, want);
    });
  }
  it('three failures give three reasons', () => {
    // ROW 9.99 (1), frontage 11.99 (2), not continuous (3); GFA 20,000 adds nothing
    assert.equal(highRiseGate({ rowM: 9.99, frontageM: 11.99, continuous: false, gfa: 20000 }).reasons.length, 3);
  });
  it('junk values fail the gate and do not throw', () => {
    for (const j of JUNK) {
      const g = highRiseGate({ rowM: any(j), frontageM: any(j), continuous: any(j), gfa: 20000 });
      assert.equal(g.allowed, false, String(j));
    }
  });
  it('numeric strings do not pass a rule check', () => {
    // A string is not a measured value. "12" must not satisfy a >= 12 m rule.
    assert.equal(highRiseGate({ rowM: '12', frontageM: 12, continuous: true, gfa: 0 }).allowed, false);
    assert.equal(highRiseGate({ rowM: 10, frontageM: '12', continuous: true, gfa: 0 }).allowed, false);
  });
});

describe('FEAT-05 cases: open space (condo 30 %, office or hotel 10 %; 4 % of GFA)', () => {
  // [type, site m², GFA m², required m², GFA governs?, pervious min m²]
  const rows = [
    ['condo', 2000, 16000, 640, true, 320, 'bySite 600, byGfa 640 -> 640; pervious 50 % = 320'],
    ['condo', 4800, 28800, 1440, false, 720, 'bySite 1440, byGfa 1152 -> 1440; pervious 720'],
    ['office', 3000, 12000, 480, true, 240, 'bySite 300, byGfa 480 -> 480; pervious 240'],
    ['office', 2000, 0, 200, false, 100, 'GFA 0: bySite 200; pervious 100'],
    ['hotel', 1000, 4000, 160, true, 80, 'bySite 100, byGfa 160 -> 160'],
    ['condo', 1000, 7500, 300, false, 150, 'tie 300 = 300: GFA does not govern'],
  ];
  for (const [type, site, gfa, want, govern, perv, why] of rows) {
    it(`${type}, site ${site}, GFA ${gfa}: ${why}`, () => {
      const o = openSpace(/** @type {any} */ (type), site, gfa);
      close(o.requiredM2, want);
      assert.equal(o.fromGfa, govern);
      close(o.perviousMinM2, perv);
    });
  }
  it('pctOfSite follows required / site', () => {
    // condo 2000 site, 640 required: 32 %
    close(openSpace('condo', 2000, 16000).pctOfSite, 32);
  });
  it('junk site or GFA counts as 0 and does not throw', () => {
    close(openSpace('condo', NaN, 10000).requiredM2, 400); // byGfa only: 4 % x 10,000
    close(openSpace('condo', -5, -5).requiredM2, 0);
    close(openSpace('condo', 2000, NaN).requiredM2, 600);
    for (const j of JUNK) openSpace('condo', any(j), any(j));
  });
});

describe('FEAT-05 cases: use conditions (plan art 17 (8) hotel, (10) office)', () => {
  // [input, expected pass, hand calculation]
  const rows = [
    [{ type: 'hotel', rooms: 80, rowM: 8 }, true, 'hotel 80 rooms is not above 80: no road rule'],
    [{ type: 'hotel', rooms: 81, rowM: 12 }, true, 'hotel 81 rooms, ROW 12 >= 12'],
    [{ type: 'hotel', rooms: 81, rowM: 11.99, nearStationM: 500 }, true, 'ROW 11.99 fails; station 500 <= 500 passes'],
    [{ type: 'hotel', rooms: 81, rowM: 11.99, nearStationM: 500.01 }, false, 'ROW 11.99 and station 500.01: both fail'],
    [{ type: 'hotel', rooms: 81, rowM: 11.99 }, false, 'ROW 11.99, station unknown: treated as not near'],
    [{ type: 'office', gfa: 10000, rowM: 8 }, true, 'office 10,000 m² is not above 10,000'],
    [{ type: 'office', gfa: 10000.01, rowM: 10, nearStationM: 700 }, false, 'office just above 10,000; ROW 10 and station 700: fail'],
    [{ type: 'office', gfa: 12000, rowM: 10, nearStationM: 300 }, true, 'office 12,000 m², ROW 10, station 300 <= 500: pass'],
    [{ type: 'office', gfa: 12000, rowM: 10, nearStationM: 700 }, false, 'office 12,000 m², ROW 10, station 700: fail'],
    [{ type: 'office', gfa: 12000, rowM: 12 }, true, 'office 12,000 m², ROW 12: pass'],
  ];
  for (const [input, want, why] of rows) {
    it(`${why} -> pass ${want}`, () => {
      const out = useConditions(any(input));
      assert.equal(out.length, 1);
      assert.equal(out[0].pass, want);
    });
  }
  it('condo: one info row, no road rule', () => {
    const out = useConditions({ type: 'condo' });
    assert.deepEqual(out.map((o) => [o.ruleId, o.pass]), [['R-USE-RES', 'info']]);
  });
  it('retail has a use row (FEAT-27); 20,000 m² on an unknown road fails', () => {
    assert.deepEqual(useConditions({ type: 'retail', gfa: 20000 }).map((o) => [o.ruleId, o.pass]), [['R-USE-RETAIL', false]]);
  });
  it('unknown size gives an info row', () => {
    assert.equal(useConditions({ type: 'office', gfa: undefined })[0].pass, 'info');
    assert.equal(useConditions({ type: 'hotel', rooms: NaN })[0].pass, 'info');
    assert.equal(useConditions({ type: 'hotel', rooms: '90', rowM: 12 })[0].pass, 'info');
  });
});

describe('FEAT-05 cases: parking (1 per 60 m² office; 1 per 120 m² large; larger governs)', () => {
  // [input, required, hand calculation]
  const rows = [
    [{ type: 'office', gfa: 12000 }, 200, 'office 12,000 / 60 = 200; large 12,000 / 120 = 100; max 200'],
    [{ type: 'office', gfa: 12001 }, 201, 'office ceil(200.02) = 201'],
    [{ type: 'office', gfa: 119 }, 2, 'office ceil(1.98) = 2; not large'],
    [{ type: 'office', gfa: 2000 }, 34, 'office 2000 / 60 = 33.33 -> 34; large needs > 2,000 m²'],
    [{ type: 'office', gfa: 2001 }, 34, 'office ceil(33.35) = 34; large ceil(16.68) = 17; max 34'],
    [{ type: 'office', gfa: 0 }, 0, 'no floor area'],
    [{ type: 'condo', units: [{ count: 50, areaM2: 65 }], gfa: 4000 }, 50, 'condo units 50 x 1 = 50; large ceil(33.3) = 34; max 50'],
    [{ type: 'condo', units: [{ count: 50, areaM2: 59.99 }], gfa: 4000 }, 34, 'unit under 60 m²: no per-unit rate; large 34 governs'],
    [{ type: 'condo', units: [{ count: 50, areaM2: 60 }], gfa: 1500, heightM: 10 }, 50, 'unit 60 m²: 50; not large (height 10 m)'],
    [{ type: 'condo', units: [{ count: 10, areaM2: 60 }], gfa: 1500, heightM: 16 }, 13, 'large (16 m and > 1,000 m²): ceil(12.5) = 13 > 10'],
    [{ type: 'condo', units: [{ count: 50, areaM2: 65 }], gfa: 1500, heightM: 14 }, 50, 'height 14 m: not large; 50 units'],
    [{ type: 'hotel', rooms: 30, gfa: 1500 }, 10, 'hotel: 10 for the first 30 rooms'],
    [{ type: 'hotel', rooms: 35, gfa: 1500 }, 11, 'hotel: 10 + ceil(5 / 5) = 11'],
    [{ type: 'hotel', rooms: 36, gfa: 1500 }, 12, 'hotel: 10 + ceil(6 / 5) = 12 (round up)'],
    [{ type: 'hotel', rooms: 80, gfa: 1500 }, 20, 'hotel: 10 + ceil(50 / 5) = 20'],
    [{ type: 'hotel', rooms: 100, gfa: 1500 }, 24, 'hotel: 10 + ceil(70 / 5) = 24'],
    [{ type: 'hotel', rooms: 110, gfa: 1500 }, 25, 'hotel: 24 + ceil(10 / 10) = 25'],
    [{ type: 'hotel', rooms: 100, gfa: 6000 }, 50, 'large 6,000 / 120 = 50 governs over 24'],
    [{ type: 'hotel', rooms: 0, gfa: 0 }, 0, 'no rooms'],
  ];
  for (const [input, want, why] of rows) {
    it(`${why} -> ${want}`, () => {
      assert.equal(parking(any(input)).required, want);
    });
  }
  it('unknown building type gives 0', () => {
    assert.equal(parking({ type: 'retail', gfa: 12000 }).required, 0);
  });
  it('junk values give 0 and do not throw', () => {
    assert.equal(parking({ type: 'office', gfa: NaN }).required, 0);
    assert.equal(parking({ type: 'office', gfa: -5 }).required, 0);
    assert.equal(parking({ type: 'condo', units: [{ count: NaN, areaM2: 70 }] }).required, 0);
    assert.equal(parking({ type: 'hotel', rooms: '50' }).required, 0);
    for (const j of JUNK) parking({ type: 'office', gfa: any(j) });
  });
});

describe('FEAT-05 cases: EIA information flags (never pass or fail)', () => {
  // [input, trigger expected, hand calculation]
  const rows = [
    [{ type: 'condo', units: [{ count: 80, areaM2: 30 }] }, true, 'condo 80 units: trigger at 80'],
    [{ type: 'condo', units: [{ count: 79, areaM2: 30 }], gfa: 3999 }, false, 'condo 79 units, 3,999 m²: no trigger'],
    [{ type: 'condo', units: [{ count: 10, areaM2: 30 }], gfa: 4000 }, true, 'condo 4,000 m²: trigger at 4,000'],
    [{ type: 'office', heightM: 23, gfa: 1000 }, true, 'office 23 m: trigger at 23 m'],
    [{ type: 'office', heightM: 22.99, gfa: 9999 }, false, 'office 22.99 m, 9,999 m²: no trigger'],
    [{ type: 'office', heightM: 10, gfa: 10000 }, true, 'office 10,000 m²: trigger'],
    [{ type: 'hotel', rooms: 80 }, true, 'hotel 80 rooms: trigger'],
    [{ type: 'hotel', rooms: 79 }, false, 'hotel 79 rooms: no trigger'],
  ];
  for (const [input, want, why] of rows) {
    it(`${why}`, () => {
      const out = eiaFlags(any(input));
      assert.equal(out[0].text.startsWith('An EIA is likely required'), want);
    });
  }
  it('always adds the airport row, tag I', () => {
    const out = eiaFlags({ type: 'condo', units: [{ count: 1, areaM2: 30 }] });
    assert.equal(out.length, 2);
    assert.ok(out.every((o) => o.tag === 'I'));
  });
  it('junk values do not throw', () => {
    assert.equal(eiaFlags({ type: 'condo', units: [{ count: NaN, areaM2: 30 }] })[0].text.startsWith('No EIA trigger'), true);
    for (const j of JUNK) eiaFlags({ type: 'office', heightM: any(j), gfa: any(j) });
  });
});

describe('FEAT-05 cases: applicableRules end to end (three Bangkok scenarios)', () => {
  /** @param {string} type */
  const flags = (ctx) => new Map(applicableRules(ctx).map((r) => [r.id, r.applies]));

  it('keeps every rule row in rule-set order', () => {
    const rows = applicableRules({ buildingType: 'condo' });
    assert.deepEqual(rows.map((r) => r.id), RULESET.rows.map((r) => r.id));
  });

  it('S1 condo, 2,000 m² site, ROW 8 m soi, GFA 4,000 m², height 20 m (low-rise)', () => {
    // Hand: low-rise (height < 23 m, GFA < 10,000 m²). Art 50 = 6 - 4 = 2 m. Condo uses no hotel or office rules.
    const ctx = { buildingType: 'condo', rowM: 8, frontageM: 15, continuous: true, gfa: 4000, heightM: 20 };
    const f = flags(ctx);
    for (const id of ['R-SB-ROAD', 'R-OPENINGS', 'R-CLEAR', 'R-OPEN-LR', 'R-USE-RES', 'R-PARK-CONDO', 'R-EIA-CONDO', 'R-PARK-LARGE']) assert.equal(f.get(id), true, id);
    for (const id of ['R-SB-HR', 'R-OPEN-HR', 'R-FRONT', 'R-ROW-CONT', 'R-FIRELANE', 'R-WIDEN', 'R-FAR-HR', 'R-FRONT-STRIP',
      'R-USE-HOTEL', 'R-USE-OFFICE', 'R-PARK-OFFICE', 'R-PARK-HOTEL', 'R-EIA-OFFICE', 'R-EIA-HOTEL',
      'R-USE-RETAIL', 'R-BONUS-PUBLIC', 'R-BONUS-PARK', 'R-CORNER', 'R-PLANE-80']) assert.equal(f.get(id), false, id);
    close(art50Setback(ctx.rowM), 2);
    // open space: bySite 600, byGfa 160 -> 600
    close(openSpace('condo', 2000, 4000).requiredM2, 600);
    // parking: 50 units of 65 m², large 4,000 / 120 -> 34; max 50
    assert.equal(parking({ type: 'condo', units: [{ count: 50, areaM2: 65 }], gfa: 4000, heightM: 20 }).required, 50);
    // EIA: 4,000 m² reaches the condo trigger
    assert.equal(eiaFlags({ type: 'condo', units: [{ count: 50, areaM2: 30 }], gfa: 4000 })[0].text.startsWith('An EIA is likely required'), true);
  });

  it('S2 condo, 4,800 m² site, ROW 30 m Sukhumvit, 40 m frontage, GFA 28,800 m², height 90 m (high-rise)', () => {
    // Hand: high-rise (90 m). Gate: ROW 30 >= 10; frontage 40 >= 12; continuous; GFA 28,800 <= 30,000. Allowed.
    const ctx = { buildingType: 'condo', rowM: 30, frontageM: 40, continuous: true, gfa: 28800, heightM: 90 };
    const f = flags(ctx);
    for (const id of ['R-SB-HR', 'R-OPEN-HR', 'R-FRONT', 'R-ROW-CONT', 'R-FIRELANE', 'R-WIDEN', 'R-FAR-HR', 'R-FRONT-STRIP', 'R-USE-RES', 'R-PARK-CONDO']) assert.equal(f.get(id), true, id);
    for (const id of ['R-SB-ROAD', 'R-OPENINGS', 'R-CLEAR', 'R-OPEN-LR', 'R-USE-HOTEL', 'R-USE-OFFICE', 'R-PARK-OFFICE']) assert.equal(f.get(id), false, id);
    assert.equal(highRiseGate({ rowM: 30, frontageM: 40, continuous: true, gfa: 28800 }).allowed, true);
    assert.deepEqual(highRiseBands()[0], { z0: 0, z1: Infinity, road: 6, neighbour: 6 });
    // open space: 30 % x 4,800 = 1,440; 4 % x 28,800 = 1,152 -> 1,440; GFA does not govern
    const o = openSpace('condo', 4800, 28800);
    close(o.requiredM2, 1440);
    assert.equal(o.fromGfa, false);
    // parking: 300 units; large 28,800 / 120 = 240; max 300
    assert.equal(parking({ type: 'condo', units: [{ count: 300, areaM2: 70 }], gfa: 28800, heightM: 90 }).required, 300);
  });

  it('S3 office, 12,000 m² GFA, ROW 10 m, station 300 m (pass) and 700 m (fail)', () => {
    // Hand: extra-large (GFA >= 10,000 m²): gate applies. ROW 10 >= 10; frontage 15 >= 12; GFA <= 30,000. Allowed.
    // Use: office > 10,000 m²: ROW >= 12 (fails at 10) or station <= 500 m.
    const ctx = { buildingType: 'office', rowM: 10, frontageM: 15, continuous: true, gfa: 12000, heightM: 60 };
    const f = flags(ctx);
    for (const id of ['R-SB-HR', 'R-OPEN-HR', 'R-FRONT', 'R-USE-OFFICE', 'R-PARK-OFFICE', 'R-PARK-LARGE', 'R-EIA-OFFICE']) assert.equal(f.get(id), true, id);
    for (const id of ['R-SB-ROAD', 'R-USE-RES', 'R-PARK-CONDO', 'R-USE-HOTEL', 'R-EIA-CONDO', 'R-EIA-HOTEL', 'R-PARK-HOTEL']) assert.equal(f.get(id), false, id);
    assert.equal(highRiseGate({ rowM: 10, frontageM: 15, continuous: true, gfa: 12000 }).allowed, true);
    assert.equal(useConditions({ type: 'office', gfa: 12000, rowM: 10, nearStationM: 300 })[0].pass, true);
    assert.equal(useConditions({ type: 'office', gfa: 12000, rowM: 10, nearStationM: 700 })[0].pass, false);
    // open space: bySite 10 % x 3,000 = 300; byGfa 4 % x 12,000 = 480 -> 480
    close(openSpace('office', 3000, 12000).requiredM2, 480);
    // parking: 12,000 / 60 = 200; large 100; max 200
    assert.equal(parking({ type: 'office', gfa: 12000, heightM: 60 }).required, 200);
    assert.equal(eiaFlags({ type: 'office', gfa: 12000, heightM: 60 })[0].text.startsWith('An EIA is likely required'), true);
  });

  it('junk context does not throw and counts as low-rise', () => {
    for (const ctx of [undefined, null, {}, { buildingType: 'hotel', heightM: NaN, gfa: 'x' }, { buildingType: 42, rowM: -5 }]) {
      assert.doesNotThrow(() => applicableRules(any(ctx)));
    }
    const f = flags({ buildingType: 'condo', heightM: NaN, gfa: 'x' });
    assert.equal(f.get('R-SB-ROAD'), true);
    assert.equal(f.get('R-SB-HR'), false);
  });
});

describe('FEAT-05 cases: junk inputs never throw (scalar and object fields)', () => {
  it('scalar functions accept every junk value', () => {
    for (const j of JUNK) {
      assert.doesNotThrow(() => lowRiseBands(any(j)));
      assert.doesNotThrow(() => bonusPct(any(j), any(j)));
      assert.doesNotThrow(() => openSpace(any(j), any(j), any(j)));
    }
  });
  it('object fields accept every junk value', () => {
    for (const j of JUNK) {
      assert.doesNotThrow(() => highRiseGate({ rowM: any(j), frontageM: any(j), continuous: any(j), gfa: any(j) }));
      assert.doesNotThrow(() => useConditions({ type: 'hotel', rooms: any(j), rowM: any(j), nearStationM: any(j), gfa: any(j) }));
      assert.doesNotThrow(() => parking({ type: 'condo', gfa: any(j), units: any(j), rooms: any(j), heightM: any(j) }));
      assert.doesNotThrow(() => eiaFlags({ type: 'condo', units: any(j), gfa: any(j), heightM: any(j), rooms: any(j) }));
    }
  });
  it('whole-argument undefined on object-taking functions does not throw', () => {
    assert.doesNotThrow(() => highRiseGate(any(undefined)));
    assert.doesNotThrow(() => useConditions(any(undefined)));
    assert.doesNotThrow(() => parking(any(undefined)));
    assert.doesNotThrow(() => eiaFlags(any(undefined)));
  });
});
