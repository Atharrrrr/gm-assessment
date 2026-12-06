// @ts-check
// FEAT-02: draw and edit the plot with terra-draw. The library loads only on the first draw or edit action
// (dynamic import, so it stays out of first paint). Drawing uses polygon mode; editing uses select mode with corner drag.

/** @typedef {import('../engine/types').LngLat} LngLat */
const MIN_AREA_M2 = 100;

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{ onPlot(ring: LngLat[], how: 'draw'|'edit'): void, onDragStart(): void }} hooks
 */
export function createDrawing(map, hooks) {
  /** @type {any} */ let draw = null;
  /** @type {Promise<any>|null} */ let loading = null;
  let id = '', dragging = false;
  let queue = /** @type {Promise<any>} */ (Promise.resolve());
  const ringOf = (/** @type {any} */ f) => /** @type {LngLat[]} */ (f.geometry.coordinates[0].slice(0, -1));

  async function load() {
    const [td, ad] = await Promise.all([import('terra-draw'), import('terra-draw-maplibre-gl-adapter')]);
    // A new shape must not cross itself and must cover at least 100 m².
    const valid = (/** @type {any} */ f) => { const a = td.ValidateMinAreaSquareMeters(f, MIN_AREA_M2); return a.valid ? td.ValidateNotSelfIntersecting(f) : a; };
    // terra-draw validates every update; a half-drawn polygon has ~0 area, so check a new drawing only when it closes.
    const validDraw = (/** @type {any} */ f, /** @type {any} */ ctx) => (ctx?.updateType === 'finish' ? valid(f) : { valid: true });
    const d = new td.TerraDraw({
      adapter: new ad.TerraDrawMapLibreGLAdapter({ map }),
      modes: [
        new td.TerraDrawPolygonMode({ validation: validDraw }),
        new td.TerraDrawSelectMode({ allowManualDeselection: false, flags: { polygon: { feature: { validation: valid, coordinates: { midpoints: { draggable: true }, draggable: true, deletable: true } } } } }),
      ],
    });
    /** @type {any} */ (d).on('finish', (/** @type {string} */ fid, /** @type {any} */ ctx) => {
      const f = d.getSnapshotFeature(fid);
      if (!f || f.geometry.type !== 'Polygon') return;
      dragging = false;
      hooks.onPlot(ringOf(f), ctx.action === 'draw' ? 'draw' : 'edit');
    });
    /** @type {any} */ (d).on('change', (/** @type {string[]} */ ids, /** @type {string} */ type, /** @type {any} */ ctx) => {
      if (type !== 'update' || ctx?.origin === 'api' || ctx?.target === 'properties' || ids[0] !== id) return;
      const f = d.getSnapshotFeature(id);
      if (!f || f.geometry.type !== 'Polygon') return;
      if (!dragging) { dragging = true; hooks.onDragStart(); }
      hooks.onPlot(ringOf(f), 'edit');
    });
    d.start();
    return d;
  }

  return {
    /** Switch tool. '' stops the tool (the library stays loaded). @param {''|'draw'|'edit'} tool @param {LngLat[]} plot */
    setTool(tool, plot) { // calls run one after the other; a failed load does not block the next call, which tries again
      const run = queue.then(() => apply(tool, plot));
      queue = run.catch(() => {});
      return run;
    },
    get editing() { return !!id; },
  };

  async function apply(/** @type {''|'draw'|'edit'} */ tool, /** @type {LngLat[]} */ plot) {
    {
      if (!tool && !draw) return;
      if (!map.isStyleLoaded()) await new Promise((r) => { map.once('idle', r); setTimeout(r, 8000); }); // terra-draw needs the style
      draw ??= await (loading ??= load().catch((e) => { loading = null; throw e; }));
      draw.clear(); dragging = false; id = '';
      if (tool === 'draw') draw.setMode('polygon');
      else if (tool === 'edit' && plot.length >= 3) {
        id = crypto.randomUUID();
        draw.addFeatures([{ id, type: 'Feature', properties: { mode: 'polygon' }, geometry: { type: 'Polygon', coordinates: [[...plot, plot[0]]] } }]);
        draw.setMode('select'); draw.selectFeature(id);
      } else draw.setMode('static');
    }
  }
}
