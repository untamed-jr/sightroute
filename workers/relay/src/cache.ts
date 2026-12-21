/**
 * A short-lived shared cache for search answers, so identical searches within an hour are answered
 * from Cloudflare's edge cache (the Workers Cache API, `caches.default`) instead of spending
 * Geoapify credits again.
 *
 * What is cached: successful, non-empty answers of autocomplete, search, category search (places)
 * and name search (placename), already translated to the Pelias-like shape the app reads. Never
 * routes, speed limits, reverse lookups (an 11 m point is rarely shared, so caching it would keep
 * a precise point for nothing), errors or empty answers.
 *
 * The key is a synthetic GET URL under the relay's own host, built only from the sanitized
 * request: endpoint, provider and the checked parameters (search text trimmed and lower-cased,
 * the bias point already rounded to 0.01°, the US filter, `lang`). It never holds the API key, the
 * app token or anything about the caller (IP, headers), and the stored entry is the translated
 * body with a `max-age`, nothing else.
 *
 * The Cache API is per Cloudflare data centre. Cloudflare's docs disagree on whether it works on
 * `*.workers.dev` (one page says its operations have no effect there, the Cache API page implies
 * they work), so the smoke test's `X-Sightroute-Cache` header is what settles it for a deploy. It
 * fails open: any cache error means asking Geoapify as before.
 */

import type { UpstreamResult } from './upstream';

/** How long an answer may be reused. Places and addresses change far more slowly than this. */
export const CACHE_TTL_SECONDS = 3600;

/**
 * Path prefix of every cache key. The version segment changes when the stored shape does, so a
 * deploy never serves an answer translated by older code.
 */
export const CACHE_PATH_PREFIX = '/__cache/v1';

/** Response header telling the smoke test whether an answer came from the cache. */
export const CACHE_HEADER = 'X-Sightroute-Cache';

export type CachedEndpoint = 'autocomplete' | 'search' | 'places' | 'placename';

export type CacheStatus = 'hit' | 'miss';

/** Parameter names that could carry a credential; never part of a key, whatever the caller does. */
const SECRET_PARAMS = /^api_?key$/i;

/**
 * The cache key for a sanitized request: `{origin}/__cache/v1/{provider}/{endpoint}?{params}`,
 * parameters sorted by name, `text` trimmed and lower-cased (geocoding ignores case). Nothing else
 * is normalized, so only requests that differ in letter case or surrounding spaces share a key.
 */
export function cacheKeyUrl(
  origin: string,
  provider: string,
  endpoint: CachedEndpoint,
  checked: URLSearchParams,
): string {
  const params = new URLSearchParams();
  const entries = [...checked.entries()]
    .filter(([name]) => !SECRET_PARAMS.test(name))
    .map(([name, value]): [string, string] => [
      name,
      name === 'text' ? value.trim().toLowerCase() : value,
    ])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [name, value] of entries) params.append(name, value);
  return `${origin}${CACHE_PATH_PREFIX}/${encodeURIComponent(provider)}/${endpoint}?${params}`;
}

function defaultCache(): Cache | undefined {
  try {
    const store = (globalThis as { caches?: CacheStorage & { default?: Cache } }).caches;
    return store?.default;
  } catch {
    return undefined;
  }
}

/** Whether a translated answer has at least one result worth keeping. */
function hasResults(body: string): boolean {
  try {
    const data = JSON.parse(body) as unknown;
    return (
      typeof data === 'object' &&
      data !== null &&
      Array.isArray((data as { features?: unknown }).features) &&
      (data as { features: unknown[] }).features.length > 0
    );
  } catch {
    return false;
  }
}

/**
 * Answers from the cache when it holds `key`, otherwise runs `load` and stores a successful,
 * non-empty result. The write goes to `waitUntil` when the runtime gives one, so the user doesn't
 * wait on it.
 */
export async function withCache(
  key: string,
  load: () => Promise<UpstreamResult>,
  ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<{ result: UpstreamResult; cache: CacheStatus }> {
  const cache = defaultCache();
  const request = new Request(key, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(request);
      if (hit) return { result: { kind: 'ok', body: await hit.text() }, cache: 'hit' };
    } catch {
      // Fail open: ask the upstream as if there were no cache.
    }
  }

  const result = await load();
  if (cache && result.kind === 'ok' && hasResults(result.body)) {
    const stored = new Response(result.body, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': `max-age=${CACHE_TTL_SECONDS}`,
      },
    });
    let write: Promise<unknown>;
    try {
      write = cache.put(request, stored).catch(() => undefined);
    } catch {
      write = Promise.resolve();
    }
    if (ctx) ctx.waitUntil(write);
    else await write;
  }
  return { result, cache: 'miss' };
}
