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
  zone: { code: 'Y10'; subzone?: string; source: 'user' | 'bma-gis' };
  buildingType: 'condo' | 'office' | 'hotel';
  bonus: { lowIncomeM2?: number; retentionM3?: number; greenLevel?: 0 | 1 | 2 | 3 | 4 };
  intent: { targetFloors?: number; unitMix?: Record<'studio' | 'one' | 'two', number>;
            parking: 'basement' | 'podium'; nearStationM?: number };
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
export interface Solid { regime: 'low' | 'high'; base: MultiPoly; z0: number;
                  top: { poly: MultiPoly; z: number | 'plane' }[] }
export interface Envelope { regime: 'low' | 'high'; allowed: boolean; reason?: string;
                     bands: Band[]; solids: Solid[]; farLineZ?: number; gfaMax: number; hDisplay: number }

export interface Floor { index: number; z0: number; z1: number; plate: MultiPoly; area: number;
                  use: 'residential' | 'office' | 'hotel' | 'parking' | 'lobby' | 'basement'; inFar: boolean }
export interface Design { key: 'A' | 'B'; name: string; regime: 'low' | 'high'; floors: Floor[];
                   gfa: number; far: number; heightRoofDeck: number; heightTop: number;
                   groundCover: number; openSpace: number; pervious: number;
                   units: number; parkingRequired: number; parkingProvided: number;
                   basementLevels: number; checks: Check[]; plans: PlanLayout[] }
export interface Check { ruleId: string; label: string; measured: number; limit: number; unit: string;
                  op: '<=' | '>=' | '=='; pass: boolean | 'info'; where?: string }
export interface PlanLayout { floorIndex: number; rooms: { kind: 'unit' | 'corridor' | 'core' | 'stair';
                       poly: Ring; area: number; label: string }[]; residual: number }

export interface Result {
  ok: true; inputsHash: string; ruleSetVersion: string;
  site: { area: number; areaRai: number; perimeter: number; edges: { length: number; kind: string }[] };
  rules: RuleRow[]; envelopes: Envelope[]; designs: Design[];
  warnings: { code: string; text: string }[]; timings: Record<string, number>;
}

/** Data-layer value with its quality label (src/data/provenance.js). */
export interface Fact<T = unknown> { value: T | null; quality: 'official' | 'osm' | 'estimated' | 'inferred' | 'missing'; basis: string }

export type ComputeReply = Result | { ok: false; error: string; inputsHash?: string };
