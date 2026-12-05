// @ts-check
// FEAT-12 (robustness): one fetch path with timeout, retry, cache and stale fallback.
// Shared HTTP layer for every integration: timeout, retry, TTL cache, stale fallback, status events.
// Never throws: always resolves to { ok: true, data, meta } or { ok: false, error, meta }.

/** @typedef {'loading'|'ready'|'cached'|'stale'|'error'} LoadState */
/** @typedef {{ source: string, url: string, fetchedAt: string, ms: number, cached: boolean, stale: boolean, attempts: number }} Meta */
/** @typedef {{ kind: 'timeout'|'network'|'http'|'parse'|'service'|'input', message: string, status?: number }} ApiError */

/** @type {Map<string, { t: number, data: any }>} */
const memory = new Map();
/** @type {Storage | null} */
let storage = null;
const PREFIX = 'gmi:v1:';

/** Use sessionStorage (browser) as a second cache level. Pass null to disable. */
export function configureCache(/** @type {Storage|null} */ s) { storage = s; }
export function clearCache() { memory.clear(); }

function readCache(key) {
  const hit = memory.get(key);
  if (hit || !storage) return hit;
  try {
    const raw = storage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const entry = JSON.parse(raw);
    memory.set(key, entry);
    return entry;
  } catch { return undefined; }
}

function writeCache(key, data) {
  const entry = { t: Date.now(), data };
  memory.set(key, entry);
  // shortcut: storage quota errors are ignored (memory copy still works); add LRU eviction if caches grow past a few MB
  try { storage?.setItem(PREFIX + key, JSON.stringify(entry)); } catch { /* quota or privacy mode */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isRetryable = (e) => e.kind === 'timeout' || e.kind === 'network' || (e.kind === 'http' && (e.status === 429 || (e.status ?? 0) >= 500));

/**
 * @param {string} url
 * @param {{
 *   source: string,
 *   method?: 'GET'|'POST', body?: string, headers?: Record<string,string>,
 *   timeoutMs?: number, retries?: number, ttlMs?: number, cacheKey?: string,
 *   check?: (json: any) => string | null,          // return an error message when a 200 body is a service error
 *   fetchImpl?: typeof fetch,
 *   onStatus?: (state: LoadState, info: { source: string, url: string }) => void,
 * }} opts
 * @returns {Promise<{ ok: true, data: any, meta: Meta } | { ok: false, error: ApiError, meta: Meta }>}
 */
export async function fetchJson(url, opts) {
  const { source, method = 'GET', body, headers, timeoutMs = 10000, retries = 1, ttlMs = 15 * 60e3,
    check, fetchImpl = globalThis.fetch, onStatus } = opts;
  const key = opts.cacheKey ?? `${method} ${url} ${body ?? ''}`;
  const t0 = Date.now();
  const meta = (cached, stale, attempts, fetchedAt = new Date().toISOString()) =>
    ({ source, url, fetchedAt, ms: Date.now() - t0, cached, stale, attempts });
  const emit = (s) => onStatus?.(s, { source, url });

  const hit = readCache(key);
  if (hit && Date.now() - hit.t < ttlMs) {
    emit('cached');
    return { ok: true, data: hit.data, meta: meta(true, false, 0, new Date(hit.t).toISOString()) };
  }

  emit('loading');
  /** @type {ApiError} */
  let error = { kind: 'network', message: 'not attempted' };
  let attempts = 0;
  for (; attempts <= retries; attempts++) {
    if (attempts) await sleep(600 * attempts);
    try {
      const res = await fetchImpl(url, {
        method, body, headers, credentials: 'omit', signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      if (!res.ok) { error = { kind: 'http', status: res.status, message: `HTTP ${res.status}: ${text.slice(0, 120)}` }; }
      else {
        let json;
        try { json = JSON.parse(text); } catch { error = { kind: 'parse', message: `not JSON: ${text.slice(0, 80)}` }; }
        if (json !== undefined) {
          const msg = check?.(json);
          if (!msg) {
            writeCache(key, json);
            emit('ready');
            return { ok: true, data: json, meta: meta(false, false, attempts + 1) };
          }
          error = { kind: 'service', message: msg };
        }
      }
    } catch (e) {
      const name = /** @type {any} */ (e)?.name;
      error = name === 'TimeoutError' || name === 'AbortError'
        ? { kind: 'timeout', message: `no answer in ${timeoutMs} ms` }
        : { kind: 'network', message: String(/** @type {any} */ (e)?.cause?.code ?? /** @type {any} */ (e)?.message ?? e) };
    }
    if (!isRetryable(error)) break;
  }

  if (hit) { // serve the old copy rather than nothing, and say so
    emit('stale');
    return { ok: true, data: hit.data, meta: meta(true, true, attempts, new Date(hit.t).toISOString()) };
  }
  emit('error');
  return { ok: false, error, meta: meta(false, false, attempts) };
}
