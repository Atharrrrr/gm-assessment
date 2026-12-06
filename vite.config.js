// FEAT-14 (deploy): production build. Static output in dist/ for Cloudflare Pages; public/_headers is copied as is.
import { defineConfig } from 'vite';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

import { RULESET } from './src/engine/rules/bkk-2556-y10.js';

const root = new URL('./', import.meta.url);

const used = new Set(); // shared: worker bundles are built first, and the main build writes the notice file

/** Writes dist/THIRD-PARTY-LICENSES.txt for the packages really in the bundle. Fails the build if one has no
 *  licence record (licences.json, from vendor.sh) or no licence file, so nothing ships without its notice. */
function thirdPartyLicences(emit = true) {
  return {
    name: 'third-party-licences',
    generateBundle(_, bundle) {
      for (const c of Object.values(bundle)) {
        if (c.type !== 'chunk') continue;
        for (const id of Object.keys(c.modules)) {
          const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id);
          if (m) used.add(m[1]);
        }
      }
      if (!emit) return;
      const records = JSON.parse(readFileSync(new URL('licences.json', root), 'utf8'));
      const parts = [...used].sort().map((name) => {
        const r = records.find((x) => x.name === name && !x.dev);
        if (!r) throw new Error(`${name} is bundled but has no runtime licence record in licences.json`);
        const dir = new URL(`node_modules/${name}/`, root);
        const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
        // Some packages ship no licence file: licences/<name>.txt holds the upstream notice, with its source.
        const own = new URL(`licences/${name.replace('/', '__')}.txt`, root);
        const src = file ? new URL(file, dir) : existsSync(own) ? own : null;
        if (!src) throw new Error(`${name} has no licence file: add licences/${name}.txt before it ships`);
        return `${name} ${r.version} (${r.license})\n\n${readFileSync(src, 'utf8').trim()}\n`;
      });
      const head = 'Third-party software in this site. Map data: © OpenStreetMap contributors (ODbL), tiles by OpenFreeMap / OpenMapTiles.\n'
        + 'Zone, station, road and building data are queried live from the BMA City Planning Dept GIS and are not stored in this site.\n';
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES.txt', source: [head, ...parts].join(`\n${'-'.repeat(72)}\n\n`) });
    },
  };
}

/** FEAT-18: the versioned rule set as pretty JSON, for agents. Exported so the test can call it without Vite. */
export function ruleSetJson() {
  const { id, version, plan, zone, params, rows } = RULESET;
  return JSON.stringify({ schema: 'dina-ruleset/1', id, version, plan, zone, params, rows, disclaimer: 'Concept study only. Not a permit and not legal advice.' }, null, 2) + '\n';
}
const ruleSetAsset = () => ({ name: 'ruleset-json', generateBundle() { this.emitFile({ type: 'asset', fileName: `rules/${RULESET.id}.v${RULESET.version}.json`, source: ruleSetJson() }); } });

export default defineConfig({
  plugins: [thirdPartyLicences(), ruleSetAsset()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    assetsInlineLimit: 0, // no inline data: assets, so CSP stays strict and every file is reviewable
    rollupOptions: { output: { chunkFileNames: 'assets/lazy/[name]-[hash].js' } }, // D-30: dynamic-import chunks are outside the 450 KB budget
    chunkSizeWarningLimit: 1200, // MapLibre alone is ~1 MB raw; the real budget (450 KB gzip) is in test/dist.test.js
  },
  // The "browser" UMD build inlines splaytree and robust-predicates, which hides them from the licence list.
  resolve: { alias: { 'polygon-clipping': 'polygon-clipping/dist/polygon-clipping.esm.js' } },
  worker: { format: 'es', plugins: () => [thirdPartyLicences(false)] },
});
