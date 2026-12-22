/**
 * Input validation and minimisation. Everything the relay sends upstream is rebuilt here from an
 * allow-list; nothing from the client request is copied wholesale.
 */

export const MAX_TEXT_LENGTH = 200;
export const MAX_BODY_BYTES = 32 * 1024;
export const MAX_EXCLUDE_LOCATIONS = 50;
/**
 * Most route locations: the start, up to 3 stops (core's `MAX_TRIP_STOPS`) and the destination.
 * Geoapify takes up to 1,000 waypoints, but each pair of neighbouring waypoints costs a credit, so
 * the relay takes no more than the app can send. Apps up to 0.3.0 always send 2.
 */
export const MAX_LOCATIONS = 5;
/**
 * Longest route the relay asks for: the straight-line distance between neighbouring `locations`,
 * added up. Geoapify charges a credit per 500 km, so without a cap one request between far-apart
 * points (or zig-zagging between them) costs dozens of credits. 5,000 km is more than any drive
 * within the contiguous US (Key West to the far corner of Washington is about 4,500 km in a
 * straight line), so no real trip is refused; the cap only stops the zig-zag. Not 1,500 km: that
 * would refuse ordinary long drives such as New York to Miami (about 1,750 km).
 */
export const MAX_TRIP_KM = 5_000;
/** Search bias: 0.01° is about 1 km. */
export const BIAS_DECIMALS = 2;
/** Reverse geocoding: 0.0001° is about 11 m, enough to name the tapped place. */
export const REVERSE_DECIMALS = 4;
export const COUNTRY = 'US';

export type InputErrorCode =
  | 'invalid_json'
  | 'invalid_request'
  | 'invalid_coordinates'
  | 'missing_text'
  | 'text_too_long'
  | 'too_many_exclusions'
  | 'invalid_category'
  | 'trip_too_long'
  | 'body_too_large';

export class InputError extends Error {
  constructor(
    readonly code: InputErrorCode,
    readonly status: 400 | 413 = 400,
  ) {
    super(code);
    this.name = 'InputError';
  }
}

export function roundTo(value: number, decimals: number): number {
  const f = 10 ** decimals;
  const r = Math.round(value * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

function isLat(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
}

function isLon(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;
}

/** Parses a query-string coordinate. Empty, non-numeric, infinite or out-of-range values throw. */
function parseCoord(raw: string, check: (v: unknown) => v is number): number {
  if (raw.trim() === '') throw new InputError('invalid_coordinates');
  const n = Number(raw);
  if (!check(n)) throw new InputError('invalid_coordinates');
  return n;
}

/** Reads an optional lat/lon pair. Both or neither must be present. */
function readPoint(params: URLSearchParams): { lat: number; lon: number } | null {
  const lat = params.get('lat');
  const lon = params.get('lon');
  if (lat === null && lon === null) return null;
  if (lat === null || lon === null) throw new InputError('invalid_coordinates');
  return { lat: parseCoord(lat, isLat), lon: parseCoord(lon, isLon) };
}

/**
 * A required point inside the US ({@link US_BOXES}), for the searches around a point: category,
 * place-name and business search. The app only searches in the US; a point elsewhere would spend
 * provider credits (and, near the poles, many index reads) for nothing.
 */
function readUsPoint(params: URLSearchParams): { lat: number; lon: number } {
  const point = readPoint(params);
  if (!point || !inUs(point.lat, point.lon)) throw new InputError('invalid_coordinates');
  return point;
}

function readText(params: URLSearchParams): string {
  const text = (params.get('text') ?? '').trim();
  if (text === '') throw new InputError('missing_text');
  if (text.length > MAX_TEXT_LENGTH) throw new InputError('text_too_long');
  return text;
}

/**
 * The result language a client asked for with `lang`. Only Spanish is accepted; anything else
 * (including `en` and a missing `lang`) is English, which is what the relay has always sent, so it
 * returns nothing and the upstream URL stays exactly as it was.
 */
function resultLanguage(params: URLSearchParams): 'es' | undefined {
  return params.get('lang') === 'es' ? 'es' : undefined;
}

/**
 * Builds the Pelias query for autocomplete and search: `text`, an optional focus point rounded to
 * {@link BIAS_DECIMALS}, and `boundary.country=US`. Any other client parameter is dropped.
 */
export function forwardGeocodeParams(params: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  out.set('text', readText(params));
  const bias = readPoint(params);
  if (bias) {
    out.set('focus.point.lat', String(roundTo(bias.lat, BIAS_DECIMALS)));
    out.set('focus.point.lon', String(roundTo(bias.lon, BIAS_DECIMALS)));
  }
  out.set('boundary.country', COUNTRY);
  const lang = resultLanguage(params);
  if (lang) out.set('lang', lang);
  return out;
}

/** Builds the Pelias reverse query: the point capped at {@link REVERSE_DECIMALS} and the country. */
export function reverseGeocodeParams(params: URLSearchParams): URLSearchParams {
  const point = readPoint(params);
  if (!point) throw new InputError('invalid_coordinates');
  const out = new URLSearchParams();
  out.set('point.lat', String(roundTo(point.lat, REVERSE_DECIMALS)));
  out.set('point.lon', String(roundTo(point.lon, REVERSE_DECIMALS)));
  out.set('boundary.country', COUNTRY);
  const lang = resultLanguage(params);
  if (lang) out.set('lang', lang);
  return out;
}

/**
 * Place categories the app offers as quick chips on the search screen. The relay maps each to
 * the provider's own category keys; the client never sends those itself.
 */
export const PLACE_CATEGORIES = [
  'gas',
  'food',
  'coffee',
  'ev_charging',
  'parking',
  'groceries',
] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

function isPlaceCategory(v: string | null): v is PlaceCategory {
  return (PLACE_CATEGORIES as readonly (string | null)[]).includes(v);
}

/**
 * Builds the category search query: `category`, one of {@link PLACE_CATEGORIES}, and the point to
 * search around, required, in the US and rounded to {@link BIAS_DECIMALS} like the search bias. Any other
 * client parameter is dropped.
 */
export function placesParams(params: URLSearchParams): URLSearchParams {
  const category = params.get('category');
  if (!isPlaceCategory(category)) throw new InputError('invalid_category');
  const point = readUsPoint(params);
  const out = new URLSearchParams();
  out.set('category', category);
  out.set('lat', String(roundTo(point.lat, BIAS_DECIMALS)));
  out.set('lon', String(roundTo(point.lon, BIAS_DECIMALS)));
  const lang = resultLanguage(params);
  if (lang) out.set('lang', lang);
  return out;
}

/**
 * Builds the place-name search query (`/v1/placename`): `text` as search takes it, and the point
 * to search around, required, in the US and rounded to {@link BIAS_DECIMALS} like the search bias. Any other
 * client parameter is dropped.
 */
export function placeNameParams(params: URLSearchParams): URLSearchParams {
  const text = readText(params);
  const point = readUsPoint(params);
  const out = new URLSearchParams();
  out.set('text', text);
  out.set('lat', String(roundTo(point.lat, BIAS_DECIMALS)));
  out.set('lon', String(roundTo(point.lon, BIAS_DECIMALS)));
  const lang = resultLanguage(params);
  if (lang) out.set('lang', lang);
  return out;
}

/**
 * Builds the business search query (`/v1/business`): `text` as search takes it, the point to search
 * around, required, in the US and rounded to {@link BIAS_DECIMALS} like the search bias, and
 * `lang=es` when asked. Any other client parameter is dropped, including the `fallback=1` that app
 * builds up to 7 still send: it once allowed a second provider and must stay accepted.
 */
export function businessParams(params: URLSearchParams): URLSearchParams {
  return placeNameParams(params);
}

/**
 * Reads a request body, stopping as soon as it exceeds `limit` bytes. Checks the bytes actually
 * received, so a missing or false `content-length` cannot get around the cap.
 */
export async function readBodyText(request: Request, limit = MAX_BODY_BYTES): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > limit) throw new InputError('body_too_large', 413);
  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new InputError('body_too_large', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

function isObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Valhalla request keys the relay forwards as they are. Anything else (device info, extras) is
 * dropped; `id`, `directions_options` and `costing_options` are checked separately. `date_time`
 * is not forwarded: the app never sends it.
 */
const ROUTE_KEYS = [
  'locations',
  'costing',
  'exclude_locations',
  'exclude_polygons',
  'alternates',
  'units',
  'language',
  'directions_type',
  'format',
  'shape_format',
] as const;

/** A request id is echoed back by Valhalla; only a short label like the app's own passes. */
const ROUTE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Narrative units Valhalla takes. */
const DIRECTION_UNITS = new Set(['miles', 'kilometers']);
/** A BCP 47 language tag such as `en-US`. */
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;

/** Rebuilds `directions_options` from the keys the app sends: `units` and `language`. */
function sanitizeDirectionsOptions(v: unknown): JsonObject | null {
  if (!isObject(v)) return null;
  const out: JsonObject = {};
  if (typeof v.units === 'string' && DIRECTION_UNITS.has(v.units)) out.units = v.units;
  if (typeof v.language === 'string' && LANGUAGE_TAG.test(v.language)) out.language = v.language;
  return Object.keys(out).length > 0 ? out : null;
}

/** Waypoint fields the relay forwards. Names, streets and other labels are dropped. */
const WAYPOINT_KEYS = [
  'lat',
  'lon',
  'type',
  'heading',
  'heading_tolerance',
  'radius',
  'preferred_side',
] as const;

/**
 * The `auto` costing options the app sends to avoid road features (Settings → Route options).
 * Valhalla reads each as a preference from 0 (avoid if at all possible) to 1.
 */
export const AVOID_COSTING_KEYS = ['use_tolls', 'use_highways', 'use_ferry'] as const;

/**
 * Rebuilds `costing_options` from the keys the app sends: `auto.use_tolls`, `auto.use_highways`
 * and `auto.use_ferry`, each a number from 0 to 1. Every other costing, option or nested value is
 * dropped, so no client data travels upstream inside it. `null` when nothing is left.
 */
function sanitizeCostingOptions(v: unknown): JsonObject | null {
  if (!isObject(v) || !isObject(v.auto)) return null;
  const auto: JsonObject = {};
  for (const key of AVOID_COSTING_KEYS) {
    const value = v.auto[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1) {
      auto[key] = value;
    }
  }
  return Object.keys(auto).length > 0 ? { auto } : null;
}

/** A route location or avoid point: on Earth and inside the US ({@link US_BOXES}). */
function sanitizeWaypoint(v: unknown): JsonObject {
  if (!isObject(v) || !isLat(v.lat) || !isLon(v.lon) || !inUs(v.lat, v.lon)) {
    throw new InputError('invalid_coordinates');
  }
  const out: JsonObject = {};
  for (const key of WAYPOINT_KEYS) {
    const value = v[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * Validates and minimises a Valhalla route body. Route endpoints keep full precision: they are the
 * trip itself, and rounding them would route to the wrong street. Every location and avoid point
 * must be in the US, and the locations together at most {@link MAX_TRIP_KM} apart.
 */
export function sanitizeRouteBody(text: string): JsonObject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InputError('invalid_json');
  }
  if (!isObject(parsed)) throw new InputError('invalid_request');

  const { locations, exclude_locations: exclude } = parsed;
  if (!Array.isArray(locations) || locations.length < 2 || locations.length > MAX_LOCATIONS) {
    throw new InputError('invalid_request');
  }
  if (exclude !== undefined) {
    if (!Array.isArray(exclude)) throw new InputError('invalid_request');
    if (exclude.length > MAX_EXCLUDE_LOCATIONS) throw new InputError('too_many_exclusions');
  }

  const out: JsonObject = {};
  for (const key of ROUTE_KEYS) {
    const value = parsed[key];
    if (value !== undefined) out[key] = value;
  }
  if (typeof parsed.id === 'string' && ROUTE_ID.test(parsed.id)) out.id = parsed.id;
  const directions = sanitizeDirectionsOptions(parsed.directions_options);
  if (directions) out.directions_options = directions;
  const costing = sanitizeCostingOptions(parsed.costing_options);
  if (costing) out.costing_options = costing;
  const waypoints = locations.map(sanitizeWaypoint);
  out.locations = waypoints;
  // sanitizeWaypoint checked that every lat and lon is a number.
  const points = waypoints.map((w) => ({ lat: Number(w.lat), lon: Number(w.lon) }));
  let tripMeters = 0;
  for (let i = 1; i < points.length; i++) tripMeters += metersBetween(points[i - 1]!, points[i]!);
  if (tripMeters > MAX_TRIP_KM * 1000) throw new InputError('trip_too_long');
  if (Array.isArray(exclude)) out.exclude_locations = exclude.map(sanitizeWaypoint);
  // Sightroute's own flag (not Valhalla's): ask for speed limits. Only a literal true passes.
  if (parsed.speed_limits === true) out.speed_limits = true;
  // Likewise: ask which stretches are on service roads (alleys, driveways, parking aisles).
  if (parsed.road_classes === true) out.road_classes = true;
  // Likewise: a traffic model by name (the smoke test compares them). The relay picks one without.
  if (parsed.traffic === 'free_flow' || parsed.traffic === 'approximated') {
    out.traffic = parsed.traffic;
  }
  return out;
}

// --- Speed limit trace (`POST /v1/speedlimit`) ----------------------------------------------------

/** A trace needs at least two fixes to say which way the driver is going. */
export const MIN_TRACE_POINTS = 2;
/** The app sends a short trace of recent fixes; Geoapify charges 1 credit per 100 waypoints. */
export const MAX_TRACE_POINTS = 8;
/** A trace's points: 5 decimals (about 1 m) is all map matching needs. */
export const TRACE_DECIMALS = 5;
/** Neighbouring points of a short trace are never further apart than this. */
export const MAX_TRACE_GAP_METERS = 1_000;
/** Times are seconds since the trace's first point, and a short trace spans at most this. */
export const MAX_TRACE_SECONDS = 300;
/** Bodies are a few hundred bytes. */
export const MAX_SPEEDLIMIT_BODY_BYTES = 2048;

/**
 * Where a trace may be: the contiguous US, Alaska, Hawaii, and Puerto Rico with the US Virgin
 * Islands, as `[south, west, north, east]` boxes. Coarse on purpose: the boxes take in some of
 * Canada and Mexico along the borders, but not their big cities away from them.
 */
export const US_BOXES: ReadonlyArray<readonly [number, number, number, number]> = [
  [24.4, -124.9, 49.4, -66.9],
  [51.2, -179.2, 71.5, -129.9],
  [18.9, -160.3, 22.3, -154.7],
  [17.6, -67.3, 18.6, -64.5],
];

export function inUs(lat: number, lon: number): boolean {
  return US_BOXES.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e);
}

function metersBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface TracePoint {
  lat: number;
  lon: number;
  /** Course over ground, whole degrees from north, 0 to 359. */
  bearing?: number;
  /** Seconds since the trace's first point. */
  t?: number;
}

/**
 * Validates and minimises a speed-limit trace: `{ points: [{ lat, lon, bearing?, t? }] }`, the
 * driver's recent fixes, oldest first. Each point must be in the US ({@link US_BOXES}) and within
 * {@link MAX_TRACE_GAP_METERS} of the one before; points are rounded to {@link TRACE_DECIMALS}
 * and bearings to whole degrees. `t` (seconds since the first point) is kept only when every
 * point has one; then the times must start at 0 or more, never go back, and span at most
 * {@link MAX_TRACE_SECONDS}. Every other key is dropped.
 */
export function sanitizeTrace(text: string): TracePoint[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InputError('invalid_json');
  }
  if (!isObject(parsed) || !Array.isArray(parsed.points)) throw new InputError('invalid_request');
  const raw = parsed.points;
  if (raw.length < MIN_TRACE_POINTS || raw.length > MAX_TRACE_POINTS) {
    throw new InputError('invalid_request');
  }

  const points: TracePoint[] = raw.map((p: unknown) => {
    if (!isObject(p) || !isLat(p.lat) || !isLon(p.lon) || !inUs(p.lat, p.lon)) {
      throw new InputError('invalid_coordinates');
    }
    const out: TracePoint = {
      lat: roundTo(p.lat, TRACE_DECIMALS),
      lon: roundTo(p.lon, TRACE_DECIMALS),
    };
    if (p.bearing !== undefined) {
      const b = p.bearing;
      if (typeof b !== 'number' || !Number.isFinite(b) || b < 0 || b > 360) {
        throw new InputError('invalid_request');
      }
      out.bearing = Math.round(b) % 360;
    }
    return out;
  });
  for (let i = 1; i < points.length; i++) {
    if (metersBetween(points[i - 1]!, points[i]!) > MAX_TRACE_GAP_METERS) {
      throw new InputError('invalid_coordinates');
    }
  }

  const times = raw.map((p) => (isObject(p) ? p.t : undefined));
  for (const t of times) {
    if (t !== undefined && (typeof t !== 'number' || !Number.isFinite(t))) {
      throw new InputError('invalid_request');
    }
  }
  if (times.every((t) => t !== undefined)) {
    const ts = times as number[];
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i]!;
      if (t < 0 || t > MAX_TRACE_SECONDS || (i > 0 && t < ts[i - 1]!)) {
        throw new InputError('invalid_request');
      }
    }
    // Relative to the first point, in whole milliseconds.
    points.forEach((p, i) => (p.t = Math.round((ts[i]! - ts[0]!) * 1000) / 1000));
  }
  return points;
}
