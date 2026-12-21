/**
 * Sightroute privacy relay. Forwards route and search requests from the app to the routing and
 * search provider with the API key added, and with nothing that identifies the user: no client
 * headers, no IP, no cookies. Logs nothing (see wrangler.toml and README.md). The only thing it
 * keeps is a short-lived shared cache of search answers (`cache.ts`): search text and a rounded
 * area for up to an hour, not tied to who searched.
 *
 * The app always speaks Valhalla (routes) and Pelias (search). With `PROVIDER = "geoapify"` the
 * relay translates to and from Geoapify (`geoapify.ts`); with `"valhalla"` it passes requests
 * through to a Valhalla/Pelias server. In Geoapify mode, when Geoapify is out of credits or down,
 * search falls over to LocationIQ and routing to openrouteservice, if their keys are set
 * (`failover.ts`).
 *
 * This is the Worker entry module: workerd treats every runtime export here as an entrypoint, so
 * export only the default handler (and types).
 */

import {
  geoapifyGeocodeToPelias,
  geoapifyGeocodeUrl,
  geoapifyMapMatchingRequest,
  geoapifyMapMatchToSpeedLimit,
  geoapifyPlaceNameToPelias,
  geoapifyPlaceNameUrl,
  geoapifyPlacesToPelias,
  geoapifyPlacesUrl,
  geoapifyRouteErrorCode,
  geoapifyRouteToValhalla,
  geoapifyRouteUrl,
} from './geoapify';
import { searchBusinesses, type BusinessConfig } from './business';
import { CACHE_HEADER, cacheKeyUrl, withCache, type CachedEndpoint } from './cache';
import {
  NO_BACKUP,
  SPEEDLIMIT_RETRY_DELAY_MS,
  takeLocationiq,
  takeOrs,
  withFailover,
  type Backup,
  type BackupConfig,
} from './failover';
import { callLocationiq, locationiqGeocodeUrl, locationiqPlaceNameUrl } from './locationiq';
import { callOrs } from './ors';
import { packTarget, servePack } from './packs';
import { checkRateLimit } from './ratelimit';
import {
  forwardGeocodeParams,
  InputError,
  placeNameParams,
  placesParams,
  readBodyText,
  MAX_SPEEDLIMIT_BODY_BYTES,
  reverseGeocodeParams,
  sanitizeRouteBody,
  sanitizeTrace,
} from './sanitize';
import {
  callUpstream,
  classifyUpstream,
  geocodeUrl,
  PLACENAME_TIMEOUT_MS,
  provider,
  requestUpstream,
  routeUrl,
  UPSTREAM_TIMEOUT_MS,
  upstreamFailureDetail,
  type GeocodeEndpoint,
  type UpstreamConfig,
  type UpstreamResult,
} from './upstream';

export interface Env extends UpstreamConfig, BackupConfig, BusinessConfig {
  /** Shared token the app sends in `X-Sightroute-Client`. Secret. */
  APP_TOKEN: string;
  /** Workers Rate Limiting binding: 180 requests per 60 s per client (see wrangler.toml). */
  RL: RateLimit;
  /**
   * The tighter limit for requests that cost provider credits whatever the cache holds: routes,
   * speed limits and the TomTom business fallback, each counted on its own (see wrangler.toml).
   * Missing (a misconfigured deploy): those requests answer 503, like a failing limiter.
   */
  RL_COSTLY: RateLimit;
  /**
   * Optional secret for the smoke test. Only a request whose `X-Sightroute-Diagnostics` header
   * matches it gets the diagnostics: the `detail` of a 400 or 502 and the `X-Sightroute-Cache`
   * header. Unset: nobody gets them.
   */
  DIAG_TOKEN?: string;
  /**
   * R2 bucket with the speed-limit packs (`packs.ts`). Optional: until the owner creates the
   * bucket and binds it, the pack routes answer 404 and the app uses the live lookup.
   */
  PACKS?: R2Bucket;
}

const CLIENT_HEADER = 'X-Sightroute-Client';
const DIAGNOSTICS_HEADER = 'X-Sightroute-Diagnostics';
const RETRY_AFTER_SECONDS = '60';

type Route = {
  method: 'GET' | 'POST';
  auth: boolean;
  /**
   * Also counted against the tighter `RL_COSTLY` limit, under this scope: requests that spend
   * provider credits on every call (the cache never answers them).
   */
  costly?: 'route' | 'speedlimit';
  handle: (req: Request, env: Env, ctx?: ExecutionContext) => Promise<Response>;
  /** Without this (a missing binding), the route does not exist: 404 before anything else. */
  enabled?: (env: Env) => boolean;
};

const ROUTES: Record<string, Route> = {
  '/v1/health': { method: 'GET', auth: false, handle: async () => json({ ok: true }) },
  '/v1/route': { method: 'POST', auth: true, costly: 'route', handle: handleRoute },
  '/v1/autocomplete': { method: 'GET', auth: true, handle: geocoder('autocomplete') },
  '/v1/search': { method: 'GET', auth: true, handle: geocoder('search') },
  '/v1/reverse': { method: 'GET', auth: true, handle: geocoder('reverse') },
  '/v1/places': { method: 'GET', auth: true, handle: handlePlaces },
  '/v1/placename': { method: 'GET', auth: true, handle: handlePlaceName },
  '/v1/business': {
    method: 'GET',
    auth: true,
    handle: handleBusiness,
    enabled: (env) => env.PLACES !== undefined,
  },
  '/v1/speedlimit': {
    method: 'POST',
    auth: true,
    costly: 'speedlimit',
    handle: handleSpeedLimit,
  },
};

/**
 * Every response goes through here: JSON, `cache-control: no-store`, and no CORS headers (the
 * relay serves the native app only, so browsers get no cross-origin access).
 */
function json(body: unknown, status = 200, extra?: Record<string, string>): Response {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  for (const [name, value] of Object.entries(extra ?? {})) headers.set(name, value);
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
}

function errorResponse(error: string, status: number, extra?: Record<string, string>): Response {
  return json({ error }, status, extra);
}

/** Constant-time comparison, so response timing reveals nothing about the token. */
function tokenMatches(given: string | null, expected: string | undefined): boolean {
  if (!expected || given === null) return false;
  const enc = new TextEncoder();
  const a = enc.encode(given);
  const b = enc.encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/**
 * Whether this request may see diagnostics (failure `detail`, the cache header): only with
 * `DIAG_TOKEN` set and a matching `X-Sightroute-Diagnostics` header. The app never sends one.
 */
function wantsDiagnostics(request: Request, env: Env): boolean {
  const secret = env.DIAG_TOKEN?.trim();
  if (!secret) return false;
  return tokenMatches(request.headers.get(DIAGNOSTICS_HEADER)?.trim() ?? null, secret);
}

/** `detail` is added to a rejection only (`upstreamFailureDetail`). */
function fromUpstream(
  result: UpstreamResult,
  extra?: Record<string, string>,
  detail?: string,
): Response {
  switch (result.kind) {
    case 'ok':
      return json(result.body, 200, extra);
    case 'rejected':
      // `JSON.stringify` leaves out an undefined `code` or `detail`.
      return json({ error: 'upstream_rejected', code: result.code, detail }, 400);
    case 'unavailable':
      return errorResponse('upstream_unavailable', 502);
  }
}

/** Applies `translate` to a successful upstream body; failures pass through unchanged. */
function translated(
  result: UpstreamResult,
  translate: (body: string) => UpstreamResult,
): UpstreamResult {
  return result.kind === 'ok' ? translate(result.body) : result;
}

/**
 * Runs a Geoapify search through the shared cache (`cache.ts`). With diagnostics only
 * (`wantsDiagnostics`), answers with `X-Sightroute-Cache: hit` or `miss`: to anyone else the
 * header would tell whether someone searched that text nearby within the hour. The key comes from
 * the sanitized parameters only.
 */
async function cachedSearch(
  request: Request,
  env: Env,
  endpoint: CachedEndpoint,
  checked: URLSearchParams,
  load: () => Promise<UpstreamResult>,
  ctx?: ExecutionContext,
): Promise<Response> {
  const key = cacheKeyUrl(new URL(request.url).origin, 'geoapify', endpoint, checked);
  const { result, cache } = await withCache(key, load, ctx);
  const show = result.kind === 'ok' && wantsDiagnostics(request, env);
  return fromUpstream(result, show ? { [CACHE_HEADER]: cache } : undefined);
}

/** Search backup: LocationIQ at `url`, within its rate limits, or null without its key. */
function locationiqBackup(env: Env, url: (key: string) => URL): Backup | null {
  const key = env.LOCATIONIQ_API_KEY;
  if (!key) return null;
  return async (timeoutMs) =>
    takeLocationiq() ? callLocationiq(url(key), timeoutMs) : { kind: 'unavailable' };
}

/**
 * For Geoapify endpoints with no backup (category search, speed limits): while Geoapify rests
 * after a quota answer (`skipWhile: 'quota'`), answer "busy" without calling it. Only when a
 * backup key is set, since only then does the relay remember failures at all.
 */
function noBackup(env: Env): Backup | null {
  return env.LOCATIONIQ_API_KEY || env.ORS_API_KEY ? NO_BACKUP : null;
}

async function handleRoute(request: Request, env: Env): Promise<Response> {
  const body = sanitizeRouteBody(await readBodyText(request));
  switch (provider(env)) {
    case 'geoapify': {
      const { url } = geoapifyRouteUrl(env, body);
      const id = typeof body.id === 'string' ? body.id : undefined;
      const key = env.ORS_API_KEY;
      const backup: Backup | null = key
        ? (timeoutMs) => callOrs(key, body, id, timeoutMs, takeOrs)
        : null;
      // Geoapify's reason for a 400, for the smoke test only (`wantsDiagnostics`). A rejection
      // never fails over, so it is only ever Geoapify's.
      const diagnostics = wantsDiagnostics(request, env);
      let detail: string | undefined;
      const result = await withFailover(async () => {
        const raw = await requestUpstream(url);
        const r = classifyUpstream(raw, geoapifyRouteErrorCode);
        if (r.kind === 'rejected' && diagnostics)
          detail = upstreamFailureDetail('geoapify', raw, env.UPSTREAM_API_KEY);
        return translated(r, (text) => geoapifyRouteToValhalla(text, id));
      }, backup);
      return fromUpstream(result, undefined, detail);
    }
    case 'valhalla': {
      // Sightroute's speed-limit flag is not a Valhalla option.
      const { speed_limits: _speedLimits, ...valhallaBody } = body;
      return fromUpstream(await callUpstream(routeUrl(env), JSON.stringify(valhallaBody)));
    }
    default:
      return errorResponse('upstream_unavailable', 502);
  }
}

function geocoder(endpoint: GeocodeEndpoint): Route['handle'] {
  return async (request, env, ctx) => {
    const query = new URL(request.url).searchParams;
    const params =
      endpoint === 'reverse' ? reverseGeocodeParams(query) : forwardGeocodeParams(query);
    switch (provider(env)) {
      case 'geoapify': {
        const load = (): Promise<UpstreamResult> =>
          withFailover(
            async () =>
              translated(
                await callUpstream(geoapifyGeocodeUrl(env, endpoint, params)),
                geoapifyGeocodeToPelias,
              ),
            locationiqBackup(env, (key) => locationiqGeocodeUrl(key, endpoint, params)),
          );
        // Reverse points (about 11 m) are rarely shared, so they are never cached.
        if (endpoint === 'reverse') return fromUpstream(await load());
        return cachedSearch(request, env, endpoint, params, load, ctx);
      }
      case 'valhalla':
        return fromUpstream(await callUpstream(geocodeUrl(env, endpoint, params)));
      default:
        return errorResponse('upstream_unavailable', 502);
    }
  };
}

/**
 * Category search near a point (the search screen's quick chips). Geoapify only: Pelias has no
 * category search the passthrough could use, so `valhalla` mode answers 502 without calling out.
 * There is no backup: while Geoapify is out it answers 502 too (`noBackup`).
 */
async function handlePlaces(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const params = placesParams(new URL(request.url).searchParams);
  if (provider(env) !== 'geoapify') return errorResponse('upstream_unavailable', 502);
  const category = params.get('category') ?? '';
  return cachedSearch(
    request,
    env,
    'places',
    params,
    () =>
      withFailover(
        async () =>
          translated(await callUpstream(geoapifyPlacesUrl(env, params)), (body) =>
            geoapifyPlacesToPelias(body, category),
          ),
        noBackup(env),
        { remember: 'quota', skipWhile: 'quota' },
      ),
    ctx,
  );
}

/**
 * Places whose name matches the text near a point (Geoapify Places `name` filter, 1 credit). The
 * app asks only when a search found no businesses. Geoapify only, like category search; while
 * Geoapify is out, a LocationIQ search bounded to the same area stands in. Only a quota answer
 * rests Geoapify (a slow name search must not take routing and speed limits down with it).
 */
async function handlePlaceName(
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
): Promise<Response> {
  const params = placeNameParams(new URL(request.url).searchParams);
  if (provider(env) !== 'geoapify') return errorResponse('upstream_unavailable', 502);
  return cachedSearch(
    request,
    env,
    'placename',
    params,
    () =>
      withFailover(
        async () =>
          translated(
            await callUpstream(geoapifyPlaceNameUrl(env, params), undefined, undefined, {
              timeoutMs: env.LOCATIONIQ_API_KEY ? PLACENAME_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS,
            }),
            geoapifyPlaceNameToPelias,
          ),
        locationiqBackup(env, (key) => locationiqPlaceNameUrl(key, params)),
        // A name search over Places can be slow (smoke runs saw it hit a 10 s timeout): that
        // says nothing about routing or map matching, so only a quota answer rests Geoapify for
        // everyone. An error rests it for name search alone, which then goes straight to
        // LocationIQ for a minute instead of waiting for the timeout each time.
        { remember: 'quota', ownCoolOff: 'placename' },
      ),
    ctx,
  );
}

/**
 * Businesses by name near a point, from Sightroute's own Overture index, with TomTom as a fallback
 * when the app allows it (`business.ts`). Works in either provider mode: neither Geoapify nor the
 * Valhalla server is asked. Without the `PLACES` binding: 404, as before the endpoint existed.
 * Never cached: the index is already Sightroute's, and TomTom answers may not be kept.
 *
 * TomTom is asked only within the client's costly limit (`RL_COSTLY`, scope `fallback`), counted
 * only when TomTom would really be asked. Over it, the index answer comes back on its own.
 */
async function handleBusiness(request: Request, env: Env): Promise<Response> {
  const result = await searchBusinesses(env, new URL(request.url).searchParams, {
    allowFallback: async () => (await checkRateLimit(env.RL_COSTLY, request, 'fallback')) === 'ok',
  });
  switch (result.kind) {
    case 'ok':
      return json(result.body);
    case 'no_index':
      return errorResponse('not_found', 404);
    case 'unavailable':
      return errorResponse('upstream_unavailable', 502);
  }
}

/**
 * The posted limit on the road the driver is on, from a short trace of recent fixes (Geoapify
 * Map Matching, 1 credit). Geoapify only: `valhalla` mode answers 502 without calling out, and
 * there is no backup, so while Geoapify is out of quota the app gets no limit (502), as before.
 * During a short error cool-off it still asks (there is nothing else to answer with), and a burst
 * limit (a plain 429) is retried once after {@link SPEEDLIMIT_RETRY_DELAY_MS}.
 */
async function handleSpeedLimit(request: Request, env: Env): Promise<Response> {
  const trace = sanitizeTrace(await readBodyText(request, MAX_SPEEDLIMIT_BODY_BYTES));
  if (provider(env) !== 'geoapify') return errorResponse('upstream_unavailable', 502);
  const { url, body } = geoapifyMapMatchingRequest(env, trace);
  // Why a 502 happened, for the smoke test only (`wantsDiagnostics`, `upstreamFailureDetail`):
  // never the key, a URL or a coordinate. Stays as set here when Geoapify was resting and so never
  // asked.
  let detail = 'geoapify resting after a quota or key refusal, not asked';
  const result = await withFailover(
    async () => {
      let raw = await requestUpstream(url, body);
      let r = classifyUpstream(raw);
      if (r.kind === 'unavailable' && r.failure === 'rate') {
        await new Promise((resolve) => setTimeout(resolve, SPEEDLIMIT_RETRY_DELAY_MS));
        raw = await requestUpstream(url, body);
        r = classifyUpstream(raw);
      }
      if (r.kind === 'unavailable')
        detail = upstreamFailureDetail('geoapify', raw, env.UPSTREAM_API_KEY);
      if (r.kind !== 'ok') return r;
      const t = geoapifyMapMatchToSpeedLimit(r.body, trace.length - 1);
      if (t.kind === 'unavailable') detail = 'geoapify HTTP 200: answer is not a FeatureCollection';
      return t;
    },
    noBackup(env),
    { remember: 'none', skipWhile: 'quota' },
  );
  if (result.kind === 'unavailable') {
    // `JSON.stringify` leaves out an undefined `detail`.
    const shown = wantsDiagnostics(request, env) ? detail : undefined;
    return json({ error: 'upstream_unavailable', detail: shown }, 502);
  }
  return fromUpstream(result);
}

/** The speed-limit pack routes (`packs.ts`): pack bytes are not JSON, so they skip `json()`. */
const packRoute: Route = {
  method: 'GET',
  auth: true,
  handle: async (request, env) => {
    const target = packTarget(new URL(request.url).pathname);
    if (!target) return errorResponse('not_found', 404);
    try {
      const res = await servePack(env.PACKS, target, request);
      return res === 'not_found' ? errorResponse('not_found', 404) : res;
    } catch {
      return errorResponse('packs_unavailable', 503);
    }
  },
};

/** The 429 or 503 answer when `limiter` refuses this request, or null to go on. */
async function rateLimited(
  limiter: RateLimit | undefined,
  request: Request,
  scope?: string,
): Promise<Response | null> {
  const limit = await checkRateLimit(limiter, request, scope);
  if (limit === 'limited') {
    return errorResponse('rate_limited', 429, { 'retry-after': RETRY_AFTER_SECONDS });
  }
  if (limit === 'unavailable') return errorResponse('rate_limiter_unavailable', 503);
  return null;
}

async function handleRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  const route = packTarget(pathname) ? packRoute : ROUTES[pathname];
  if (!route || (route.enabled && !route.enabled(env))) return errorResponse('not_found', 404);
  if (request.method !== route.method) {
    return errorResponse('method_not_allowed', 405, { allow: route.method });
  }

  if (route.auth) {
    if (!tokenMatches(request.headers.get(CLIENT_HEADER), env.APP_TOKEN)) {
      return errorResponse('unauthorized', 401);
    }
    const limited = await rateLimited(env.RL, request);
    if (limited) return limited;
    if (route.costly) {
      const costlyLimited = await rateLimited(env.RL_COSTLY, request, route.costly);
      if (costlyLimited) return costlyLimited;
    }
  }

  try {
    return await route.handle(request, env, ctx);
  } catch (err) {
    if (err instanceof InputError) return errorResponse(err.code, err.status);
    return errorResponse('internal_error', 500);
  }
}

export default {
  fetch: (request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> =>
    handleRequest(request, env, ctx),
} satisfies ExportedHandler<Env>;
