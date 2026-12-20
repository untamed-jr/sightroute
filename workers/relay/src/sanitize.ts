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
 * search around, required and rounded to {@link BIAS_DECIMALS} like the search bias. Any other
 * client parameter is dropped.
 */
export function placesParams(params: URLSearchParams): URLSearchParams {
  const category = params.get('category');
  if (!isPlaceCategory(category)) throw new InputError('invalid_category');
  const point = readPoint(params);
  if (!point) throw new InputError('invalid_coordinates');
  const out = new URLSearchParams();
  out.set('category', category);
  out.set('lat', String(roundTo(point.lat, BIAS_DECIMALS)));
  out.set('lon', String(roundTo(point.lon, BIAS_DECIMALS)));
  const lang = resultLanguage(params);
  if (lang) out.set('lang', lang);
  return out;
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

function sanitizeWaypoint(v: unknown): JsonObject {
  if (!isObject(v) || !isLat(v.lat) || !isLon(v.lon)) throw new InputError('invalid_coordinates');
  const out: JsonObject = {};
  for (const key of WAYPOINT_KEYS) {
    const value = v[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * Validates and minimises a Valhalla route body. Route endpoints keep full precision: they are the
 * trip itself, and rounding them would route to the wrong street.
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
  out.locations = locations.map(sanitizeWaypoint);
  if (Array.isArray(exclude)) out.exclude_locations = exclude.map(sanitizeWaypoint);
  // Sightroute's own flag (not Valhalla's): ask for speed limits. Only a literal true passes.
  if (parsed.speed_limits === true) out.speed_limits = true;
  return out;
}
