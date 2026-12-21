import {
  buildValhallaRequest,
  decodePolyline,
  isValhallaNoRouteCode,
  NoRouteError,
  parsePeliasFeatures,
  parseValhallaResponse,
  roundForPrivacy,
  ValhallaError,
  type LatLng,
  type Place,
  type PlaceCategory,
  type Route,
  type RouteProvider,
  type RouteRequest,
  type SpeedUnit,
} from '@sightroute/core';
import Constants from 'expo-constants';

import { getLanguage, ROUTING_LANGUAGE, type Language } from '../i18n/language';

/**
 * CONTRACT (implemented by Task 10 — search & routing).
 * Client for the Sightroute privacy relay (workers/relay). Never sends anything the relay
 * doesn't need; bias coordinates are rounded with core's `roundForPrivacy`.
 */
export interface RelayClient extends RouteProvider {
  autocomplete(text: string, near?: LatLng, signal?: AbortSignal): Promise<Place[]>;
  search(text: string, near?: LatLng, signal?: AbortSignal): Promise<Place[]>;
  reverse(point: LatLng, signal?: AbortSignal): Promise<Place | null>;
  /**
   * Places of a category (the search screen's chips) around `near`, which is rounded to 0.01°
   * (about 1 km) before it is sent, like the search bias. Up to 20, in the relay's order.
   */
  places(category: PlaceCategory, near: LatLng, signal?: AbortSignal): Promise<Place[]>;
  /**
   * Businesses and other named places whose name matches `text` around `near` (rounded to 0.01°
   * like the search bias). Asked only when a search found no business. Nothing (not an error)
   * when the relay rejects it or is too old to know it (404).
   */
  placesByName(text: string, near: LatLng, signal?: AbortSignal): Promise<Place[]>;
  /**
   * Businesses whose name matches `text` around `near` (rounded to 0.01° like the search bias),
   * from Sightroute's own Overture index; each carries `source`. With `fallback`, the relay may
   * also ask TomTom when its index finds too little, so the app sets it only once typing pauses
   * or on the search key. null when the relay is too old to know the endpoint, or runs without the
   * index (404): the caller then uses `placesByName` as before. Nothing (not an error) when the
   * relay rejects the request.
   */
  businesses(
    text: string,
    near: LatLng,
    options?: { fallback?: boolean },
    signal?: AbortSignal,
  ): Promise<Place[] | null>;
  /**
   * The posted limit on the road at the end of a short trace of recent fixes (oldest first), with
   * the stretch of road it holds for. Points go out rounded to 5 decimals, bearings to whole
   * degrees and times to 0.1 s since the first point.
   */
  speedLimit(trace: readonly TracePoint[], signal?: AbortSignal): Promise<SpeedLimitAnswer>;
}

/** One fix of a speed-limit trace. */
export interface TracePoint {
  lat: number;
  lon: number;
  /** Course over ground, degrees from north. */
  bearing?: number;
  /** Seconds since the trace's first point. */
  t?: number;
}

/** The relay's answer for the road at the end of a trace. */
export interface SpeedLimitAnswer {
  /** The posted limit, or null when the road has none known. */
  limit: { value: number; unit: SpeedUnit } | null;
  /** The matched stretch of that road, or null when the trace matched no road. */
  shape: LatLng[] | null;
  roadClass?: string;
}

/** Network failure, timeout, 5xx/502/503, 401 or 429 from the relay. */
export class RelayUnavailableError extends Error {
  constructor(
    message = 'Routing temporarily unavailable',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'RelayUnavailableError';
  }
}

/** Header the relay checks; the only identifying-looking thing we send, and it is per-app. */
const CLIENT_HEADER = 'X-Sightroute-Client';
/** Per-request limit. The relay itself gives up on the upstream after 10 s. */
export const RELAY_TIMEOUT_MS = 15_000;
/** The relay refuses longer search text. */
const MAX_TEXT = 200;
/** The relay caps reverse points at 4 decimals (about 11 m); match it. */
const REVERSE_DECIMALS = 4;

type Endpoint =
  | 'route'
  | 'autocomplete'
  | 'search'
  | 'reverse'
  | 'places'
  | 'placename'
  | 'business'
  | 'speedlimit';

/** Trace points: 5 decimals (about 1 m), what the relay sends on. */
const TRACE_DECIMALS = 5;

/** What came back from the relay, after transport errors were mapped. */
type RelayResult =
  | { kind: 'ok'; body: unknown }
  | { kind: 'rejected'; code?: number }
  | { kind: 'unavailable'; status?: number };

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function query(params: Record<string, string | number>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

/** Search text as the relay accepts it: trimmed and at most 200 characters. */
function cleanText(text: string): string {
  return text.trim().slice(0, MAX_TEXT);
}

function validPoint(p: LatLng | undefined): p is LatLng {
  return (
    p !== undefined &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lon) <= 180
  );
}

/**
 * Builds a client for the relay at `baseUrl`. Every request carries only `accept`, the app token
 * in `X-Sightroute-Client`, and `content-type` on the route POST: no cookies, no user agent of our
 * own, nothing about the user.
 *
 * Errors:
 * - the caller's `signal` aborting rethrows the abort as-is (an `AbortError`);
 * - network failure, the 15 s timeout, any unexpected status (401, 404, 429, 5xx, ...) or an
 *   unreadable body: `RelayUnavailableError` with the HTTP status when there was one;
 * - routes, `400 upstream_rejected`: `NoRouteError` for Valhalla's no-route codes (and when no code
 *   is given, which the relay documents as usually meaning no route), otherwise `ValhallaError`;
 * - search and reverse, `400 upstream_rejected`: no results;
 * - places, `400 upstream_rejected`: `RelayUnavailableError`, since the app's own fixed category
 *   request was refused, which is not the same as nothing nearby.
 */
export function createRelayClient(
  baseUrl: string,
  token: string,
  /** The language to ask for results and turn instructions in. English sends nothing extra. */
  language: () => Language = () => 'en',
): RelayClient {
  const base = baseUrl.replace(/\/+$/, '');

  /**
   * Adds `lang=es` for Spanish and nothing for English, so an English request is exactly what
   * 0.2.1 and 0.3.0 send. The relay only passes `es` on; any other value is ignored there.
   */
  function withLanguage(params: Record<string, string | number>): Record<string, string | number> {
    return language() === 'es' ? { ...params, lang: 'es' } : params;
  }

  async function call(
    endpoint: Endpoint,
    init: { method: 'GET' | 'POST'; query?: string; body?: string },
    signal?: AbortSignal,
  ): Promise<RelayResult> {
    if (signal?.aborted) throw abortError();
    if (!base) return { kind: 'unavailable' };

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, RELAY_TIMEOUT_MS);
    const onCallerAbort = (): void => controller.abort();
    signal?.addEventListener('abort', onCallerAbort);

    const headers: Record<string, string> = { accept: 'application/json', [CLIENT_HEADER]: token };
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    const url = `${base}/v1/${endpoint}${init.query ? `?${init.query}` : ''}`;

    try {
      let response: Response;
      try {
        response = await fetch(url, {
          method: init.method,
          headers,
          body: init.body,
          credentials: 'omit',
          signal: controller.signal,
        });
      } catch {
        if (signal?.aborted && !timedOut) throw abortError();
        return { kind: 'unavailable' };
      }

      let body: unknown;
      try {
        body = (await response.json()) as unknown;
      } catch {
        if (signal?.aborted && !timedOut) throw abortError();
        return { kind: 'unavailable', status: response.status };
      }

      if (response.ok) return { kind: 'ok', body };
      if (response.status === 400 && isRecord(body) && body.error === 'upstream_rejected') {
        return typeof body.code === 'number'
          ? { kind: 'rejected', code: body.code }
          : { kind: 'rejected' };
      }
      return { kind: 'unavailable', status: response.status };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onCallerAbort);
    }
  }

  function unavailable(status?: number): RelayUnavailableError {
    return new RelayUnavailableError(undefined, status);
  }

  /** Parses a relay body, mapping a malformed one to `RelayUnavailableError`. */
  function parse<T>(body: unknown, parser: (json: unknown) => T): T {
    try {
      return parser(body);
    } catch (err) {
      if (err instanceof ValhallaError) throw err;
      throw unavailable(200);
    }
  }

  async function geocode(
    endpoint: 'autocomplete' | 'search',
    text: string,
    near: LatLng | undefined,
    signal: AbortSignal | undefined,
  ): Promise<Place[]> {
    const clean = cleanText(text);
    if (!clean) {
      if (signal?.aborted) throw abortError();
      return [];
    }
    const params: Record<string, string | number> = { text: clean };
    if (validPoint(near)) {
      const bias = roundForPrivacy(near, 2);
      params.lat = bias.lat;
      params.lon = bias.lon;
    }
    const result = await call(
      endpoint,
      { method: 'GET', query: query(withLanguage(params)) },
      signal,
    );
    if (result.kind === 'rejected') return [];
    if (result.kind === 'unavailable') throw unavailable(result.status);
    return parse(result.body, parsePeliasFeatures);
  }

  return {
    async route(req: RouteRequest, signal?: AbortSignal): Promise<Route[]> {
      // English keeps the request as it always was (`en-US`); Spanish asks for `es-US`.
      const body = JSON.stringify(
        buildValhallaRequest(
          language() === 'es' && req.language === undefined
            ? { ...req, language: ROUTING_LANGUAGE.es }
            : req,
        ),
      );
      const result = await call('route', { method: 'POST', body }, signal);
      if (result.kind === 'unavailable') throw unavailable(result.status);
      if (result.kind === 'rejected') {
        if (result.code === undefined || isValhallaNoRouteCode(result.code)) {
          throw new NoRouteError();
        }
        throw new ValhallaError(result.code, `Routing error ${result.code}`);
      }
      const routes = parse(result.body, parseValhallaResponse);
      if (routes.length === 0) throw new NoRouteError();
      return routes;
    },

    autocomplete: (text, near, signal) => geocode('autocomplete', text, near, signal),
    search: (text, near, signal) => geocode('search', text, near, signal),

    async reverse(point: LatLng, signal?: AbortSignal): Promise<Place | null> {
      if (!validPoint(point)) return null;
      const p = roundForPrivacy(point, REVERSE_DECIMALS);
      const result = await call(
        'reverse',
        { method: 'GET', query: query(withLanguage({ lat: p.lat, lon: p.lon })) },
        signal,
      );
      if (result.kind === 'rejected') return null;
      if (result.kind === 'unavailable') throw unavailable(result.status);
      return parse(result.body, parsePeliasFeatures)[0] ?? null;
    },

    async places(category: PlaceCategory, near: LatLng, signal?: AbortSignal): Promise<Place[]> {
      if (!validPoint(near)) {
        if (signal?.aborted) throw abortError();
        return [];
      }
      const p = roundForPrivacy(near, 2);
      const result = await call(
        'places',
        { method: 'GET', query: query(withLanguage({ category, lat: p.lat, lon: p.lon })) },
        signal,
      );
      if (result.kind === 'ok') return parse(result.body, parsePeliasFeatures);
      throw unavailable(result.kind === 'unavailable' ? result.status : 400);
    },

    async placesByName(text: string, near: LatLng, signal?: AbortSignal): Promise<Place[]> {
      const clean = cleanText(text);
      if (!clean || !validPoint(near)) {
        if (signal?.aborted) throw abortError();
        return [];
      }
      const p = roundForPrivacy(near, 2);
      const result = await call(
        'placename',
        { method: 'GET', query: query(withLanguage({ text: clean, lat: p.lat, lon: p.lon })) },
        signal,
      );
      if (result.kind === 'ok') return parse(result.body, parsePeliasFeatures);
      // A relay deployed before this endpoint answers 404: no extra results, not a failure.
      if (result.kind === 'rejected' || result.status === 404) return [];
      throw unavailable(result.status);
    },

    async businesses(
      text: string,
      near: LatLng,
      options: { fallback?: boolean } = {},
      signal?: AbortSignal,
    ): Promise<Place[] | null> {
      const clean = cleanText(text);
      if (!clean || !validPoint(near)) {
        if (signal?.aborted) throw abortError();
        return [];
      }
      const p = roundForPrivacy(near, 2);
      const params: Record<string, string | number> = { text: clean, lat: p.lat, lon: p.lon };
      if (options.fallback) params.fallback = 1;
      const result = await call(
        'business',
        { method: 'GET', query: query(withLanguage(params)) },
        signal,
      );
      if (result.kind === 'ok') return parse(result.body, parsePeliasFeatures);
      if (result.kind === 'rejected') return [];
      if (result.status === 404) return null;
      throw unavailable(result.status);
    },

    async speedLimit(
      trace: readonly TracePoint[],
      signal?: AbortSignal,
    ): Promise<SpeedLimitAnswer> {
      const points = trace.map((fix) => {
        const r = roundForPrivacy(fix, TRACE_DECIMALS);
        const point: TracePoint = { lat: r.lat, lon: r.lon };
        if (fix.bearing !== undefined && Number.isFinite(fix.bearing) && fix.bearing >= 0) {
          point.bearing = Math.round(fix.bearing) % 360;
        }
        if (fix.t !== undefined && Number.isFinite(fix.t)) point.t = Math.round(fix.t * 10) / 10;
        return point;
      });
      const result = await call(
        'speedlimit',
        { method: 'POST', body: JSON.stringify({ points }) },
        signal,
      );
      if (result.kind === 'rejected') return { limit: null, shape: null };
      if (result.kind === 'unavailable') throw unavailable(result.status);
      return parse(result.body, parseSpeedLimit);
    },
  };
}

function parseSpeedLimit(body: unknown): SpeedLimitAnswer {
  if (!isRecord(body)) throw new TypeError('Invalid speed limit');
  const { speed_limit: value, unit, shape, road_class: roadClass } = body;
  if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) {
    throw new TypeError('Invalid speed limit');
  }
  if (unit !== 'mph' && unit !== 'km/h') throw new TypeError('Invalid speed limit');
  const answer: SpeedLimitAnswer = {
    limit: value === null ? null : { value, unit: unit === 'mph' ? 'mph' : 'kmh' },
    shape: typeof shape === 'string' && shape !== '' ? decodePolyline(shape, 6) : null,
  };
  if (answer.shape !== null && typeof roadClass === 'string') answer.roadClass = roadClass;
  return answer;
}

let shared: RelayClient | undefined;

function extraString(key: string): string {
  const extra: unknown = Constants.expoConfig?.extra;
  if (!isRecord(extra)) return '';
  const value = extra[key];
  return typeof value === 'string' ? value : '';
}

/**
 * App-wide client built from `expo-constants` extra.relayUrl / extra.relayToken. Without a relay
 * URL every call fails with `RelayUnavailableError`, so the app degrades to map and alerts only.
 */
export function getRelayClient(): RelayClient {
  shared ??= createRelayClient(extraString('relayUrl'), extraString('relayToken'), getLanguage);
  return shared;
}

/** The relay's base URL (no trailing slash) and app token, for requests outside the client. */
export function relayConfig(): { url: string; token: string } {
  return { url: extraString('relayUrl').replace(/\/+$/, ''), token: extraString('relayToken') };
}
