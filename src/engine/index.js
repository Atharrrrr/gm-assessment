// @ts-check
// FEAT-10 (live pipeline): engine entry point. Pure: no DOM, no network. Runs in the worker and in tests.
// Pipeline: validate plot -> local ring -> envelopes -> designs -> checks -> rules. Never throws.
import { validatePlot } from './geo/validate.js';
import { buildEnvelopes } from './envelope.js';
import { buildDesigns } from './designs/index.js';
import { checkAll } from './designs/check.js';
import { applicableRules, bonusPct } from './rules/applicable.js';
import { RULESET } from './rules/bkk-2556-y10.js';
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
    lap('validate');

    // Local edge i runs from ring[i] to ring[i+1]; edgeSrc[i] is the input edge it came from.
    const n = v.ring.length;
    const siteEdges = v.ring.map((p, i) => {
      const q = v.ring[(i + 1) % n], src = v.edgeSrc[i];
      return { length: Math.hypot(q[0] - p[0], q[1] - p[1]), kind: edges[src]?.kind === 'road' ? 'road' : 'neighbour', src };
    });
    const roadEdges = siteEdges.flatMap((e, i) => (e.kind === 'road' ? [i] : []));
    const road = roads.find((r) => r.id === edges[siteEdges[roadEdges[0]]?.src]?.roadId) ?? roads[0];
    const rowM = road?.rowM ?? NaN;
    const roadId = edges[siteEdges[roadEdges[0]]?.src]?.roadId;
    const frontageM = Math.max(0, ...roadEdges.map((i) => siteEdges[i].length));
    const bonus = bonusPct(inputs.bonus ?? {}, v.area).pct;
    /** @type {{code: string, text: string}[]} */ const extra = [];
    if (roadEdges.length && !roads.some((r) => r.id === roadId)) extra.push({ code: 'ROAD_UNKNOWN', text: 'A road side has no road width; the first road is used.' });
    if (intent.parking === 'podium') extra.push({ code: 'PODIUM_NOT_MODELLED', text: 'Podium parking is not modelled yet; a basement is used.' });

    const base = { ring: v.ring, roadEdges, rowM, f2f: a?.f2f, groundF2f: a?.groundF2f, parapet: a?.parapet };
    // The display toggles are not passed on: designs must stay valid when a layer is hidden.
    const env = buildEnvelopes({ ...base, continuous: road?.continuousToWideRoad === true, bonusPct: bonus });
    lap('envelope');
    const ctx = { ...base, type: inputs.buildingType, nearStationM: intent.nearStationM,
      intent: { floors: intent.targetFloors, mix: intent.unitMix, parking: 'basement' } };
    const built = buildDesigns(env, ctx);
    lap('designs');
    const designs = checkAll(built.designs, env, ctx);
    lap('checks');
    const rules = applicableRules({ buildingType: inputs.buildingType, rowM, frontageM, continuous: road?.continuousToWideRoad === true,
      gfa: Math.max(0, ...designs.map((d) => d.gfa)), heightM: Math.max(0, ...designs.map((d) => d.heightRoofDeck)) });
    lap('rules');

    // rowM and buildingType are extra Result fields (the adapter reads them); types.d.ts is the lead's to update.
    // rowM is 0 (not NaN) in the reply when the road width is missing or not a number: the reply must hold finite numbers only.
    return /** @type {any} */ ({ ok: true, inputsHash, rowM: Number.isFinite(rowM) ? rowM : 0, buildingType: inputs.buildingType, ruleSetVersion: `${RULESET.id}@${RULESET.version}`,
      site: { origin: v.origin, ring: v.ring, area: v.area, areaRai: v.area / RAI, perimeter: siteEdges.reduce((s, e) => s + e.length, 0),
        edges: siteEdges, roadEdges, frontageM },
      rules, envelopes: [env.low, env.high], designs,
      warnings: merge([v.warnings, extra, env.low.warnings, env.high.warnings, built.warnings]), timings });
  } catch (err) {
    return { ok: false, error: 'The plot could not be worked out. Check the outline and try again.', inputsHash };
  }
}
