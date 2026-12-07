// @ts-check
// FEAT-10 (live pipeline): engine entry point. Pure: no DOM, no network. Runs in the worker and in tests.
// Pipeline: validate plot -> local ring -> envelopes -> designs -> checks -> rules. Never throws.
import { validatePlot } from './geo/validate.js';
import { buildEnvelopes } from './envelope.js';
import { buildDesigns } from './designs/index.js';
import { checkAll } from './designs/check.js';
import { applicableRules, bonusPct } from './rules/applicable.js';
import { RULESET, zoneParams } from './rules/bkk-2556-y10.js';
import { zoneDef } from './rules/zones.js';
import { layoutDesign } from './layout/index.js';
import { sizesFor, GOALS } from './program/goals.js';
import { typicalProgram, onFloors, normalise } from './program/program.js';
import { multiArea } from './geo/polygon.js';
import { findings, pickBest, typeFit } from './feasibility.js';
import { hashInputs } from '../state/hash.js';

const RAI = 1600; // m² in one rai

export { hashInputs };

/** Warnings from every stage, without repeats.
 * @param {{code: string, text: string}[][]} lists */
const merge = (lists) => [...new Map(lists.flat().map((w) => [w.code + w.text, w])).values()];

/**
 * @param {import('./types').Inputs} inputs
 * @returns {import('./types').ComputeReply}
 */
export function compute(inputs) {
  let inputsHash = '';
  try {
    inputsHash = hashInputs(inputs);
    if (inputs?.version !== 1) return { ok: false, error: 'unsupported inputs version', inputsHash };
    const { plot, edges = [], roads = [], assumptions: a, intent = /** @type {any} */ ({}) } = inputs;
    /** @type {Record<string, number>} */ const timings = {};
    let t0 = performance.now();
    const lap = (/** @type {string} */ k) => { const t = performance.now(); timings[k] = Math.round((t - t0) * 100) / 100; t0 = t; };

    const kinds = (Array.isArray(plot) ? plot : []).map((_, i) => (edges[i]?.kind === 'road' ? `road:${edges[i].roadId ?? ''}` : 'neighbour'));
    const v = validatePlot(plot, kinds);
    if (!v.ok) return { ok: false, error: v.message, inputsHash };
    const [lon, lat] = v.origin; // a box round the Bangkok province: the rules hold nowhere else
    if (lon < 100.32 || lon > 100.95 || lat < 13.48 || lat > 13.96) return { ok: false, error: 'The plot is outside Bangkok. These rules apply in Bangkok only.', inputsHash };
    lap('validate');

    // Local edge i runs from ring[i] to ring[i+1]; edgeSrc[i] is the input edge it came from.
    const n = v.ring.length;
    const siteEdges = v.ring.map((p, i) => {
      const q = v.ring[(i + 1) % n], src = v.edgeSrc[i];
      return { length: Math.hypot(q[0] - p[0], q[1] - p[1]), kind: edges[src]?.kind === 'road' ? 'road' : 'neighbour', src };
    });
    const roadEdges = siteEdges.flatMap((e, i) => (e.kind === 'road' ? [i] : []));
    // FEAT-16b: group the road edges by road. An edge with an unknown road id uses the first road.
    const roadOf = (/** @type {number} */ i) => roads.find((r) => r.id === edges[siteEdges[i].src]?.roadId) ?? roads[0];
    /** @type {Map<string, {id: string, rowM: number, continuous: boolean, edges: number[]}>} */ const used = new Map();
    for (const i of roadEdges) {
      const r = roadOf(i), id = r?.id ?? '';
      if (!used.has(id)) used.set(id, { id, rowM: r?.rowM ?? NaN, continuous: r?.continuousToWideRoad === true, edges: [] });
      used.get(id)?.edges.push(i);
    }
    const usedRoads = [...used.values()].sort((a, b) => (Number.isFinite(b.rowM) ? b.rowM : -1) - (Number.isFinite(a.rowM) ? a.rowM : -1));
    const main = usedRoads[0];
    const road = main ? roads.find((r) => r.id === main.id) : roads[0];
    const rowM = main ? main.rowM : roads[0]?.rowM ?? NaN; // the widest road
    const lenOf = (/** @type {number[]} */ es) => Math.max(0, ...es.map((i) => siteEdges[i].length));
    const frontageM = lenOf(roadEdges);
    // FEAT-23: a zone the app cannot model gives a clear reason. A preview zone runs with FAR and OSR only.
    const zd = zoneDef(inputs.zone);
    if (zd && zd.status === 'unsupported') return { ok: false, error: `Zone ${zd.code} (${zd.nameEn}) is not a housing or commercial zone, so this tool cannot check a building there.`, inputsHash };
    const zone = zoneParams(inputs.zone), useChecked = zone.status === 'supported';
    const bonus = bonusPct(inputs.bonus ?? {}, v.area, zone.far).pct;
    /** @type {{code: string, text: string}[]} */ const extra = [];
    if (!useChecked) extra.push({ code: 'ZONE_PREVIEW', text: `Rules for zone ${zone.code} are only partly checked: floor area and open space are checked, the use rules are not.` });
    if (!zone.known) extra.push({ code: 'ZONE_DEFAULT', text: 'This zone is not supported yet; zone ย.10 is used.' });
    if (roadEdges.some((i) => !roads.some((r) => r.id === edges[siteEdges[i].src]?.roadId))) extra.push({ code: 'ROAD_UNKNOWN', text: 'A road side has no road width; the first road is used.' });
    if (usedRoads.length > 1) extra.push({ code: 'CORNER_PLOT', text: 'Corner plot: each road side uses its own width; the stricter road height limit applies.' });
    if (intent.parking === 'podium') extra.push({ code: 'PODIUM_NOT_MODELLED', text: 'Podium parking is not modelled yet; a basement is used.' });

    const base = { ring: v.ring, roadEdges, rowM, far: zone.far, osrPctGfa: zone.osrPctGfa,
      roads: usedRoads.length > 1 ? usedRoads : undefined, f2f: a?.f2f, groundF2f: a?.groundF2f, parapet: a?.parapet };
    // The display toggles are not passed on: designs must stay valid when a layer is hidden.
    const env = buildEnvelopes({ ...base, continuous: road?.continuousToWideRoad === true, bonusPct: bonus });
    lap('envelope');
    const type = /** @type {import('./p3').BuildingTypeId} */ (['condo', 'office', 'hotel', 'retail', 'mixed'].includes(inputs.buildingType) ? inputs.buildingType : 'condo');
    const goals = { target: intent.target, podium: intent.podium, slim: intent.slim }, sizes = sizesFor(type, intent.size);
    const ctx = { ...base, zone: zone.code, type: inputs.buildingType, nearStationM: intent.nearStationM, goals, sizes,
      intent: { floors: intent.targetFloors, mix: intent.unitMix, parking: 'basement' } };
    // FEAT-33/34: every design is laid out with the spaces the user asked for. With no list of their own, they get the typical spaces that fit.
    const mainEdge = roadEdges.reduce((/** @type {number} */ b, i) => (b < 0 || siteEdges[i].length > siteEdges[b].length ? i : b), -1), p0 = v.ring[Math.max(0, mainEdge)], p1 = v.ring[(Math.max(0, mainEdge) + 1) % n];
    const roadDir = /** @type {[number, number]} */ ([p1[1] - p0[1], p0[0] - p1[0]]);
    const own = inputs.program && inputs.program.type === type ? normalise(inputs.program) : null;
    const want = GOALS[type].target && Number.isFinite(intent.target) ? +/** @type {number} */ (intent.target) : 0;
    const memo = new Map(), cache = new Map();
    const plan = (/** @type {import('./p3').Program} */ program) => { const b = buildDesigns(env, { ...ctx, memo, layout: (/** @type {'A'|'B'|'C'} */ key, /** @type {{ plate: import('./types').MultiPoly }[]} */ floors) =>
      layoutDesign({ design: key, plates: floors, type, program: onFloors(program, floors.length).program, mix: intent.unitMix, sizes, podium: goals.podium, roadDir, f2f: a?.f2f, edits: inputs.edits?.[key], cache }) }); return { ...b, designs: checkAll(b.designs, env, ctx) }; };
    let program = own ?? typicalProgram(type, intent.targetFloors ?? 24, 0.45 * multiArea((env.low.slices[0] ?? env.high.slices[0])?.plate ?? []));
    let built = plan(program), best = pickBest(built.designs, want);
    if (!own && best) { // the typical list is ours, so what does not fit is made smaller, then left out
      const bad = () => new Set(best?.layout?.map.flatMap((k) => best?.layout?.floors[k].unmet ?? []) ?? []);
      for (let k = 0; k < 2 && best && bad().size; k++) {
        const b = bad();
        program = { ...program, spaces: program.spaces.flatMap((s) => (!b.has(s.id) ? [s] : k === 0 && s.areaM2 * s.qty > 30 ? [{ ...s, qty: Math.max(1, Math.round(s.qty / 2)), areaM2: Math.max(10, Math.round(s.areaM2 * 0.12) * 5) }] : [])).map((s, _, all) => ({ ...s, adjacent: s.adjacent.filter((x) => all.some((q) => q.id === x)) })) };
        built = plan(program); best = pickBest(built.designs, want);
      }
    }
    lap('designs');
    const designs = built.designs;
    const fitCtx = { type, area: v.area, env, designs, best, program, own: !!own, intent, goals, zone: zoneDef(zone.code), rowM, sizes };
    const found = findings(fitCtx), fits = typeFit(fitCtx);
    lap('findings');
    const rules = applicableRules({ buildingType: inputs.buildingType, rowM, frontageM, continuous: road?.continuousToWideRoad === true,
      gfa: Math.max(0, ...designs.map((d) => d.gfa)), zone: zone.code, heightM: Math.max(0, ...designs.map((d) => d.heightRoofDeck)) });
    lap('rules');

    // rowM and buildingType are extra Result fields (the adapter reads them); types.d.ts is the lead's to update.
    // rowM is 0 (not NaN) in the reply when the road width is missing or not a number: the reply must hold finite numbers only.
    return /** @type {any} */ ({ ok: true, inputsHash, rowM: Number.isFinite(rowM) ? rowM : 0, buildingType: inputs.buildingType, ruleSetVersion: `${RULESET.id}@${RULESET.version}`,
      zone: { code: zone.code, far: zone.far, osrPctGfa: zone.osrPctGfa, status: zone.status, useChecked },
      site: { origin: v.origin, ring: v.ring, area: v.area, areaRai: v.area / RAI, perimeter: siteEdges.reduce((s, e) => s + e.length, 0),
        edges: siteEdges, roadEdges, frontageM,
        roads: usedRoads.map((r) => ({ id: r.id, rowM: Number.isFinite(r.rowM) ? r.rowM : 0, edges: r.edges, frontageM: lenOf(r.edges) })) },
      rules, envelopes: [env.low, env.high], designs, best: best?.key ?? null, findings: found, fits, program,
      warnings: merge([v.warnings, extra, env.low.warnings, env.high.warnings, built.warnings]), timings });
  } catch (err) {
    return { ok: false, error: 'The plot could not be worked out. Check the outline and try again.', inputsHash };
  }
}
