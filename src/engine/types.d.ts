// FEAT-05..FEAT-09: engine contract (planning file 02 §3). Types only: no runtime code.
// Written first so the worker, state, UI and tests can be built against it before the engine exists.
export type LngLat = [number, number];
export type XY = [number, number];                       // local metres
export type Ring = XY[];                                  // CCW, not closed
export type MultiPoly = Ring[][];                         // polygons with holes (holes appear after setbacks)

export type Tag = 'V' | 'I' | 'A' | 'Q';                  // verified, inferred, assumption, open
export type Confidence = 'Verified' | 'Provisional' | 'Dummy';   // UI wording (D-22)

export interface Inputs {                                 // the whole user state that drives compute()
  version: 1;
  plot: LngLat[];                                  // drawn outline
  edges: EdgeInput[];                              // same length as plot
  roads: RoadInput[];
  zone: string;                                    // FEAT-17/23: plan zone code ('ย.10', 'พ.3', full BMA codes ok); missing gives ย.10
  buildingType: import('./p3').BuildingTypeId;
  bonus: { lowIncomeM2?: number; retentionM3?: number; greenLevel?: 0 | 1 | 2 | 3 | 4 };
  intent: { targetFloors?: number; unitMix?: Record<'studio' | 'one' | 'two', number>;
            parking: 'basement' | 'podium'; nearStationM?: number;
            size?: 's' | 'm' | 'l'; target?: number; podium?: number; slim?: number };  // FEAT-34 goals: unit size, homes or rooms wanted (0 = as many as fit), shop floors (mixed), extra setback (m)
  program?: import('./p3').Program | null;         // FEAT-34: the spaces; missing = the typical spaces of the type
  edits?: Record<string, Record<string, import('./p3').Edit[]>>;  // FEAT-36: room edits per design and floor
  assumptions: { f2f: number; groundF2f: number; parapet: number; netToGross: number;
                 basementInFar: boolean };
  toggles: { setbacks: boolean; plane: boolean; regime: boolean; far: boolean };  // display only
}
export interface EdgeInput { kind: 'road' | 'neighbour'; roadId?: string }
export interface RoadInput { id: string; name?: string; rowM: number; rowAssumed: boolean;
                      continuousToWideRoad: boolean; lanes?: number }

export interface RuleRow { id: string; nameEn: string; nameTh: string; value: number | string; unit: string;
                    instrument: string; article: string; url?: string; tag: Tag; confidence: Confidence;
                    applies: boolean; note?: string }

export interface Band { z0: number; z1: number; setbacks: number[] }        // per edge, metres
/** Road plane (art 49): d(p) = nx*x + ny*y + c is the distance to the far road line; height limit z = 2*d(p). */
export interface PlaneLine { nx: number; ny: number; c: number }
/** One prism of the envelope: base `poly` from z0 up to a flat top at `top`, or up to the road plane (top = 'plane',
 *  only where z0 <= 2d <= z1 inside poly, so the sloped top never leaves the band). */
export interface Solid { band: number; poly: MultiPoly; z0: number; z1: number; top: number | 'plane';
                  plane?: number }  // plane: index into Envelope.planes for a sloped top (default 0)
/** One storey of floor-area capacity inside the envelope (FAR fill). */
export interface Slice { index: number; z0: number; z1: number; plate: MultiPoly; area: number;
                  counted?: number }  // counted: capacity area used for FAR (low-rise plates are capped below 10,000 m²)
export interface Envelope { regime: 'low' | 'high'; allowed: boolean; reason?: string;
                     bands: Band[]; solids: Solid[]; plane: PlaneLine | null;
                     planes?: PlaneLine[];  // FEAT-16b: one plane per road, widest road first; plane = planes[0]. The stricter plane wins
                     slices: Slice[]; farLineZ?: number; gfaMax: number; hDisplay: number;
                     warnings: { code: string; text: string }[] }

export interface Floor { index: number; z0: number; z1: number; plate: MultiPoly; area: number;
                  use: 'residential' | 'office' | 'hotel' | 'retail' | 'parking' | 'lobby' | 'basement'; inFar: boolean }
export interface Design { key: 'A' | 'B' | 'C'; name: string; regime: 'low' | 'high'; floors: Floor[];
                   gfa: number; far: number; heightRoofDeck: number; heightTop: number;
                   groundCover: number; openSpace: number; pervious: number;
                   units: number; parkingRequired: number; parkingProvided: number;
                   basementLevels: number; checks: Check[]; plans: PlanLayout[];
                   // FEAT-08: footprint = ground cover polygon; fireLane = 6 m ring area (high-rise, not pervious);
                   // openRequired = required open space; mix = unit counts (condo), rooms = hotel keys; notes = assumptions shown in the UI
                   footprint: MultiPoly; fireLane: number; openRequired: number;
                   mix?: { studio: number; one: number; two: number }; rooms?: number;
                   notes: { code: string; text: string; v?: Record<string, number | string> }[];
                   layout?: import('./p3').DesignLayout }  // FEAT-33: the plan of every floor
export interface Check { ruleId: string; label: string; measured: number; limit: number; unit: string;
                  op: '<=' | '>=' | '=='; pass: boolean | 'info'; where?: string }
export interface PlanLayout { floorIndex: number; rooms: { kind: 'unit' | 'corridor' | 'core' | 'stair';
                       poly: Ring; area: number; label: string }[]; residual: number }

export interface Result {
  ok: true; inputsHash: string; ruleSetVersion: string;
  rowM: number; buildingType: Inputs['buildingType'];   // FEAT-10: the adapter reads these, not the current UI state
  zone: { code: string; far: number; osrPctGfa: number; status: 'supported' | 'preview'; useChecked: boolean };   // FEAT-17/23: preview = use rules not checked
  site: { origin: LngLat; ring: Ring; area: number; areaRai: number; perimeter: number;
          edges: { length: number; kind: string; src: number }[]; roadEdges: number[]; frontageM: number;
          roads: { id: string; rowM: number; edges: number[]; frontageM: number }[] };   // FEAT-16b: widest road first
  rules: RuleRow[]; envelopes: Envelope[]; designs: Design[]; best: 'A' | 'B' | 'C' | null;  // best: the design DINA proposes
  findings: import('./p3').Finding[]; fits: Record<string, 'ok' | 'warn' | 'stop'>; program: import('./p3').Program;  // FEAT-34/35: program = the spaces in use
  warnings: { code: string; text: string }[]; timings: Record<string, number>;
}

/** Data-layer value with its quality label (src/data/provenance.js). */
export interface Fact<T = unknown> { value: T | null; quality: 'official' | 'osm' | 'estimated' | 'inferred' | 'missing'; basis: string }

export type ComputeReply = Result | { ok: false; error: string; inputsHash?: string };
