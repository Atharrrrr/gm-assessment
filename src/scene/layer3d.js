// @ts-check
// FEAT-11: the 3D scene on the map. One three.js layer inside the MapLibre map: same canvas, same WebGL context, shared depth buffer.
// three loads on first use (dynamic import), so it stays out of first paint. If it fails, the SVG 3D view still works.
import { makeFrame, envelopeMesh, designMesh, triCount, resolveFacade, textureKey, PRESETS } from './mesh.js';

/** @typedef {typeof import('three')} Three */
const ID = 'dina-3d';
const VARS = { env: '--scene-envelope', far: '--scene-setback', a: '--scene-design-a', b: '--scene-design-b', c: '--scene-design-c', line: '--shade' };

/** Colours from the design-system tokens, read now so the layer follows light and dark. */
function readColours() {
  const st = getComputedStyle(document.documentElement);
  return /** @type {Record<keyof typeof VARS, string>} */ (Object.fromEntries(Object.entries(VARS).map(([k, v]) => [k, st.getPropertyValue(v).trim() || '#808080'])));
}

/** Build the scene objects for one set of inputs. `tally` counts live geometries and materials, so tests can see leaks.
 * @param {Three} T @param {{ env: ReturnType<typeof envelopeMesh>, design: ReturnType<typeof designMesh> }} m
 * @param {ReturnType<typeof readColours>} cols @param {'A'|'B'|'C'} key @param {{ geometries: number, materials: number }} tally
 * @param {{ f: ReturnType<typeof resolveFacade>, map: any }} [fx] FEAT-30: the look of the design and its window texture (owned by the caller, not disposed here) */
export function buildGroup(T, m, cols, key, tally, fx) {
  const group = new T.Group();
  /** @param {number[]} pos @param {number[]} [shade] @param {string} [base] @param {number[]} [uv] */
  const geo = (pos, shade, base, uv) => {
    const g = new T.BufferGeometry(); tally.geometries++;
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
    if (uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
    if (shade && base) {
      const c = new T.Color(base), rgb = new Float32Array(shade.length * 3);
      shade.forEach((s, i) => { rgb[3 * i] = c.r * s; rgb[3 * i + 1] = c.g * s; rgb[3 * i + 2] = c.b * s; });
      g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    }
    return g;
  };
  const mat = (/** @type {any} */ M, /** @type {any} */ p) => { tally.materials++; return new M(p); };
  const add = (/** @type {any} */ o, /** @type {number} */ order) => { o.frustumCulled = false; o.renderOrder = order; group.add(o); };
  const lines = (/** @type {number[]} */ pos, /** @type {string} */ color, /** @type {number} */ opacity) => new T.LineSegments(geo(pos), mat(T.LineBasicMaterial, { color, transparent: true, opacity }));
  if (m.design) { // opaque, drawn first
    const base = fx ? fx.f.colour : cols[/** @type {'a'|'b'|'c'} */ (key.toLowerCase())], op = fx ? PRESETS[fx.f.material].opacity : 1;
    add(new T.Mesh(geo(m.design.tris.pos, m.design.tris.shade, base, fx?.map ? m.design.tris.uv : undefined),
      mat(T.MeshBasicMaterial, { vertexColors: true, side: T.DoubleSide, ...(fx?.map ? { map: fx.map } : {}), ...(op < 1 ? { transparent: true, opacity: op } : {}) })), 1);
    add(lines(m.design.lines, cols.line, 0.35), 2);
  }
  if (m.env) {
    add(new T.Mesh(geo(m.env.tris.pos), mat(T.MeshBasicMaterial, { color: cols.env, transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide })), 3);
    add(lines(m.env.edges, cols.env, 0.9), 4);
    if (m.env.far.length) { // dashes are in metres: the scene is in metres
      const far = new T.LineSegments(geo(m.env.far), mat(T.LineDashedMaterial, { color: cols.far, dashSize: 3, gapSize: 4 }));
      far.computeLineDistances(); add(far, 5);
    }
  }
  return group;
}

/** FEAT-30: one window-band texture for one floor (tile = TILE_W m wide, one floor tall, v up). White wall, a darker band, faint seams per material.
 * Made once per `textureKey` by the layer. @param {Three} T @param {{ material: keyof typeof PRESETS, windowPct: number }} f */
export function makeFacadeTexture(T, f) {
  const N = 128, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d')), band = (N * f.windowPct) / 100, y = (N - band) / 2;
  g.fillStyle = '#fff'; g.fillRect(0, 0, N, N);
  g.fillStyle = PRESETS[f.material].win; g.fillRect(0, y, N, band);
  g.fillStyle = '#fff'; g.fillRect(0, y, 3, band); // a mullion at every tile edge
  g.fillStyle = 'rgba(0,0,0,.14)';
  if (f.material === 'brick' || f.material === 'stone') for (let k = 1; k < 8; k++) if (k * 16 < y || k * 16 > y + band) g.fillRect(0, k * 16, N, 1);
  if (f.material === 'metal') for (let k = 1; k < 4; k++) g.fillRect(k * 32, 0, 1, N);
  const tex = new T.CanvasTexture(cv); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

/** Free the GPU buffers of a group. @param {any} group @param {{ geometries: number, materials: number }} tally */
export function disposeGroup(group, tally) {
  for (const o of [...group.children]) { o.geometry.dispose(); tally.geometries--; o.material.dispose(); tally.materials--; group.remove(o); }
}

/** @param {import('maplibre-gl').Map} map */
export function createLayer3d(map) {
  const tally = { geometries: 0, materials: 0 }, count = { builds: 0, tris: 0 };
  let status = /** @type {'idle'|'loading'|'ready'|'failed'} */ ('idle'), T = /** @type {Three|null} */ (null);
  const textures = /** @type {Map<string, any>} */ (new Map());
  let visible = false, key = /** @type {any[]} */ ([]), eased = false, tilted = false, last = /** @type {any} */ (null);
  let renderer = /** @type {any} */ (null), group = /** @type {any} */ (null), scene = /** @type {any} */ (null), camera = /** @type {any} */ (null), model = /** @type {any} */ (null);

  const fail = (/** @type {unknown} */ e) => { if (status === 'failed') return; status = 'failed'; visible = false; console.error('3D layer off:', e); setTimeout(() => { try { if (map.getLayer(ID)) map.removeLayer(ID); } catch { /* the map is gone */ } }); }; // not inside a render call

  /** @type {import('maplibre-gl').CustomLayerInterface} */
  const layer = {
    id: ID, type: 'custom', renderingMode: '3d',
    onAdd(_m, gl) {
      const t = /** @type {Three} */ (T);
      renderer = new t.WebGLRenderer({ canvas: map.getCanvas(), context: gl });
      renderer.autoClear = false;
      scene = new t.Scene(); camera = new t.Camera(); model = new t.Matrix4();
    },
    onRemove() { if (group) { disposeGroup(group, tally); group = null; } textures.forEach((x) => x.dispose()); textures.clear(); renderer?.dispose(); renderer = null; },
    render(gl, args) {
      if (!visible || !renderer || !group) return;
      try { // no allocation here: the matrices are reused
        renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); // three keeps the size from construction; the map canvas resizes
        camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(model);
        renderer.resetState();
        renderer.render(scene, camera);
      } catch (e) { fail(e); }
    },
  };

  /** Show the layer: build when the inputs changed, ease the camera the first time. */
  function apply() {
    const { st, c, reduce } = last, cols = readColours(), design = st.step >= 5 ? c.opts[st.opt] : null, fx = design ? resolveFacade(st.facade, st.opt, cols[/** @type {'a'|'b'|'c'} */ (st.opt.toLowerCase())]) : null, k = [c, st.opt, !!design, Object.values(cols).join(), JSON.stringify(fx)];
    const rebuild = k.some((v, i) => v !== key[i]), was = visible;
    if (rebuild) {
      key = k;
      const t = /** @type {Three} */ (T), f = makeFrame(st.result.site.origin);
      if (group) { scene.remove(group); disposeGroup(group, tally); }
      const m = { env: envelopeMesh(c, f), design: designMesh(design, f) };
      const tk = fx ? textureKey(fx) : '';
      for (const [id, x] of textures) if (id !== tk) { x.dispose(); textures.delete(id); } // only the texture in use stays
      if (fx && !textures.has(tk)) textures.set(tk, makeFacadeTexture(t, fx));
      group = buildGroup(t, m, cols, st.opt, tally, fx ? { f: fx, map: textures.get(tk) } : undefined); scene.add(group);
      // translate to the origin, then scale metres to Mercator units (y flips: Mercator y points south)
      model.set(f.m, 0, 0, f.at[0], 0, -f.m, 0, f.at[1], 0, 0, f.m, 0, 0, 0, 0, 1);
      count.builds++; count.tris = triCount(m.env?.tris) + triCount(m.design?.tris);
    }
    visible = true;
    if (!eased && st.plot.length >= 3 && map.getPitch() < 20) { // once, and never against a tilt the user chose
      eased = tilted = true;
      const b = st.plot.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])], [180, 90, -180, -90]);
      map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 140, bottom: 60, left: 60, right: 60 }, maxZoom: 17.3, // 18.5 cut a 70 m tower off the top of the frame (browser check 06 Dec)
      pitch: 55, duration: reduce ? 0 : 900 });
    }
    if (rebuild || !was) map.triggerRepaint();
  }

  function load() {
    status = 'loading';
    import('three').then((m) => {
      T = m; status = 'ready'; map.addLayer(layer);
      if (last?.on) apply();
    }).catch(fail);
  }

  return {
    /** Call after every draw. Shows the layer in the map view from step 3, with the design from step 5.
     * @param {import('../state/store.js').State} st @param {any} c view model @param {boolean} [reduce] @returns {boolean} the 3D layer is (or is about to be) shown */
    sync(st, c, reduce = false) {
      const on = st.view === 'map' && st.step >= 3 && !!c && !c.env.blocked && !!st.result?.ok;
      last = { st, c, reduce, on };
      if (!on || status === 'failed') { // after a failure, still put back the tilt at step 2
        if (visible) { visible = false; map.triggerRepaint(); }
        if (tilted && st.step <= 2 && map.getPitch() > 0 && !map.isMoving()) map.easeTo({ pitch: 0, duration: reduce ? 0 : 500 }); // fitPlot already flattens when it moves the camera
        if (st.step <= 2) { tilted = false; eased = false; }
        return false;
      }
      if (status === 'idle') load();
      else if (status === 'ready') apply();
      return true;
    },
    /** For tests and the browser check. */
    stats: () => ({ status, visible, builds: count.builds, tris: count.tris, geometries: tally.geometries, materials: tally.materials, textures: textures.size }),
  };
}
