/**
 * Translation between the app's Valhalla/Pelias contract and Geoapify's Routing and Geocoding
 * APIs (https://apidocs.geoapify.com/, OpenAPI 3.1 specs "Routing API" 1.2.2, "Address
 * Autocomplete API" 1.1.3, "Forward Geocoding API" and "Reverse Geocoding API", read Dec 2026).
 *
 * The app keeps talking Valhalla and Pelias: it POSTs a Valhalla route body and reads a Valhalla
 * `trip`, and it reads Pelias GeoJSON from search. This module turns the sanitized Valhalla body
 * into a Geoapify routing GET, and Geoapify's answers back into the shapes
 * `parseValhallaResponse` and `parsePeliasFeatures` in `@sightroute/core` read.
 *
 * Everything sent upstream is rebuilt here from values `sanitize.ts` already checked. An upstream
 * error body (which can echo the request URL, and with it the key) is never passed on; a route or
 * speed-limit failure carries only its sanitized message (`upstreamFailureDetail`).
 */

import { encodePolyline, type Point } from './polyline';
import type { PlaceCategory, TracePoint } from './sanitize';
import type { UpstreamConfig, UpstreamResult } from './upstream';

export type GeoapifyGeocodeEndpoint = 'autocomplete' | 'search' | 'reverse';

/**
 * Longest routing URL the relay sends. Geoapify documents no URL-length limit and no maximum
 * number of avoid locations, so this stays well under the ~8 KB that common servers and proxies
 * accept. With 5-decimal coordinates the app's 50 exclusions take about 2 KB, so the cap only
 * matters if `MAX_EXCLUDE_LOCATIONS` grows.
 */
export const MAX_ROUTE_URL_LENGTH = 7000;

/** Avoid points are camera positions: 5 decimals (about 1 m) is plenty and keeps the URL short. */
export const AVOID_DECIMALS = 5;

/** Route endpoints keep 6 decimals (about 0.1 m), the precision the app sends. */
const WAYPOINT_DECIMALS = 6;

/** Valhalla's "No path could be found for input". Core's `isValhallaNoRouteCode` accepts it. */
export const NO_ROUTE_CODE = 442;

/** Results per text search; Pelias' default, and Geoapify charges per request, not per result. */
export const GEOCODE_LIMIT = 10;

/** The app is US-only. */
const COUNTRY_CODE = 'us';

/** Languages Geoapify's routing `lang` parameter takes (routing OpenAPI spec). */
const ROUTING_LANGS = new Set([
  'bg',
  'ca',
  'cs',
  'da',
  'de',
  'el',
  'en-GB',
  'en',
  'es',
  'et',
  'fi',
  'fr',
  'hi',
  'hu',
  'it',
  'ja',
  'nb-NO',
  'nl',
  'pl',
  'pt-BR',
  'pt',
  'ro',
  'ru',
  'sk',
  'sl',
  'sv',
  'tr',
  'uk',
]);

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Fixed decimals without trailing zeros, and never exponent notation. */
function coord(value: number, decimals: number): string {
  const s = value.toFixed(decimals);
  const trimmed = s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  return trimmed === '-0' ? '0' : trimmed;
}

function withKey(url: URL, cfg: UpstreamConfig): URL {
  if (cfg.UPSTREAM_API_KEY) url.searchParams.set('apiKey', cfg.UPSTREAM_API_KEY);
  return url;
}

// --- Routing request ----------------------------------------------------------------------------

/** `miles`/`kilometers` (Valhalla) to `imperial`/`metric` (Geoapify). */
function routingUnits(body: Json): 'imperial' | 'metric' | undefined {
  const options = isObject(body.directions_options) ? body.directions_options : {};
  const units = options.units ?? body.units;
  if (units === 'miles') return 'imperial';
  if (units === 'kilometers') return 'metric';
  return undefined;
}

/**
 * A BCP 47 tag (the app sends `en-US`) to one of Geoapify's routing languages: the exact tag, then
 * its primary subtag, then `en`.
 */
export function routingLang(tag: unknown): string {
  if (typeof tag !== 'string') return 'en';
  if (ROUTING_LANGS.has(tag)) return tag;
  const primary = tag.split('-')[0]?.toLowerCase() ?? '';
  return ROUTING_LANGS.has(primary) ? primary : 'en';
}

function routeLanguage(body: Json): string {
  const options = isObject(body.directions_options) ? body.directions_options : {};
  return routingLang(options.language ?? body.language);
}

function points(value: unknown): Point[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (p): p is Point & Json => isObject(p) && isFiniteNumber(p.lat) && isFiniteNumber(p.lon),
  );
}

/**
 * Valhalla `via` and `through` stops shape the route without splitting it into legs; Geoapify's
 * `pass_through` does the same. Any other intermediate stop keeps Geoapify's default, `stopover`.
 */
function passThrough(locations: unknown): boolean {
  if (!Array.isArray(locations) || locations.length < 3) return false;
  return locations
    .slice(1, -1)
    .every((l) => isObject(l) && (l.type === 'via' || l.type === 'through'));
}

/**
 * Avoid rules for the excluded points, `location:lat,lon` each, rounded to
 * {@link AVOID_DECIMALS} and deduplicated, in the order the app sent them (its own exclusions
 * first, then the cameras on the best route so far).
 */
export function avoidRules(excludes: unknown): string[] {
  const seen = new Set<string>();
  const rules: string[] = [];
  for (const p of points(excludes)) {
    const rule = `location:${coord(p.lat, AVOID_DECIMALS)},${coord(p.lon, AVOID_DECIMALS)}`;
    if (seen.has(rule)) continue;
    seen.add(rule);
    rules.push(rule);
  }
  return rules;
}

/**
 * Valhalla `auto` costing options to Geoapify's road-feature avoid rules. A value of 0 (what the
 * app sends) becomes the rule at full importance; any other value is not sent.
 */
const ROAD_AVOIDS: ReadonlyArray<readonly [key: string, rule: string]> = [
  ['use_tolls', 'tolls'],
  ['use_highways', 'highways'],
  ['use_ferry', 'ferries'],
];

/**
 * Avoid rules for road features: `tolls`, `highways` and `ferries`, in that order, for each
 * `costing_options.auto` option set to 0. Each one adds 1 Geoapify credit to the request.
 */
export function roadAvoidRules(costingOptions: unknown): string[] {
  const auto = isObject(costingOptions) && isObject(costingOptions.auto) ? costingOptions.auto : {};
  return ROAD_AVOIDS.filter(([key]) => auto[key] === 0).map(([, rule]) => rule);
}

export interface RouteUrlResult {
  url: URL;
  /** Avoid points sent. Fewer than requested only when the URL cap cut the list. */
  avoidCount: number;
}

/**
 * Builds the Geoapify routing GET for a sanitized Valhalla body:
 * `waypoints=lat,lon|lat,lon`, `mode=drive`, `format=json`, `details=instruction_details`
 * (maneuver types, street names and spoken instructions), `units`, `lang`, and one `avoid`
 * parameter: the road features from `costing_options` (`tolls|highways|ferries`) first, then
 * `location:lat,lon|...` from `exclude_locations`, joined with `|` as Geoapify's docs show
 * (`avoid=tolls:1|ferries|location:35.234045,-80.836392`). With the app's `speed_limits: true`
 * or `road_classes: true`, `details` also has `route_details` (road attributes), which costs
 * Geoapify one more credit per waypoint pair. `traffic: 'approximated'` asks for typical rush-hour
 * speeds. A trip's stops (intermediate `break` locations)
 * keep Geoapify's default `stopover`, one leg each; every waypoint pair costs a credit, which is
 * why `sanitize.ts` caps the locations at `MAX_LOCATIONS`.
 *
 * Not forwarded, because Geoapify has no equivalent: `alternates` (one route per request),
 * `heading` and the other per-waypoint options.
 *
 * If the avoid list would push the URL past `maxLength`, later points are dropped and the first
 * ones the app sent are kept. Road-feature rules are never dropped.
 */
export function geoapifyRouteUrl(
  cfg: UpstreamConfig,
  body: Json,
  maxLength = MAX_ROUTE_URL_LENGTH,
): RouteUrlResult {
  const url = new URL(`${trimSlash(cfg.UPSTREAM_BASE)}/v1/routing`);
  const params = url.searchParams;
  params.set(
    'waypoints',
    points(body.locations)
      .map((p) => `${coord(p.lat, WAYPOINT_DECIMALS)},${coord(p.lon, WAYPOINT_DECIMALS)}`)
      .join('|'),
  );
  params.set('mode', 'drive');
  if (passThrough(body.locations)) params.set('intermediate_waypoint_mode', 'pass_through');
  const units = routingUnits(body);
  if (units) params.set('units', units);
  params.set('lang', routeLanguage(body));
  // Road details (speed limits, road classes) cost one more credit per waypoint pair: only when asked.
  params.set(
    'details',
    body.speed_limits === true || body.road_classes === true
      ? 'instruction_details,route_details'
      : 'instruction_details',
  );
  // Typical rush-hour speeds (`traffic.ts`). Geoapify's default is empty roads.
  if (body.traffic === 'approximated') params.set('traffic', 'approximated');
  params.set('format', 'json');
  withKey(url, cfg);

  const roads = roadAvoidRules(body.costing_options);
  const rules = avoidRules(body.exclude_locations);
  let avoidCount = rules.length;
  const withAvoid = (n: number): URL => {
    const u = new URL(url);
    const all = [...roads, ...rules.slice(0, n)];
    if (all.length > 0) u.searchParams.set('avoid', all.join('|'));
    return u;
  };
  let out = withAvoid(avoidCount);
  while (avoidCount > 0 && out.toString().length > maxLength) {
    avoidCount--;
    out = withAvoid(avoidCount);
  }
  return { url: out, avoidCount };
}

// --- Routing response ---------------------------------------------------------------------------

/**
 * Geoapify's instruction `type` names (routing API reference, StepInstruction) to Valhalla's
 * integer maneuver types, which core maps to its own. Valhalla's own names that Geoapify might
 * also return (`Continue`, `RampRight`, ...) are included.
 */
const MANEUVER_TYPES: Record<string, number> = {
  None: 0,
  StartAt: 1,
  StartAtRight: 2,
  StartAtLeft: 3,
  DestinationReached: 4,
  DestinationReachedRight: 5,
  DestinationReachedLeft: 6,
  Becomes: 7,
  Straight: 8,
  Continue: 8,
  SlightRight: 9,
  Right: 10,
  SharpRight: 11,
  TurnAroundRight: 12,
  UturnRight: 12,
  TurnAroundLeft: 13,
  UturnLeft: 13,
  SharpLeft: 14,
  Left: 15,
  SlightLeft: 16,
  RampStraight: 17,
  RampRight: 18,
  RampLeft: 19,
  ExitRight: 20,
  ExitLeft: 21,
  StayStraight: 22,
  StayRight: 23,
  StayLeft: 24,
  Merge: 25,
  Roundabout: 26,
  RoundaboutEnter: 26,
  RoundaboutExit: 27,
  FerryEnter: 28,
  FerryExit: 29,
  Transit: 30,
  TransitTransfer: 31,
  TransitRemainOn: 32,
  TransitConnectionStart: 33,
  TransitConnectionTransfer: 34,
  TransitConnectionDestination: 35,
  PostTransitConnectionDestination: 36,
  MergeRight: 37,
  MergeLeft: 38,
};

/**
 * The Valhalla maneuver type for a Geoapify instruction type. An unknown or missing name becomes
 * a start on a leg's first step, an arrival on its last, and 0 ("none") otherwise.
 */
export function valhallaManeuverType(name: unknown, index: number, count: number): number {
  if (typeof name === 'string' && Object.hasOwn(MANEUVER_TYPES, name)) {
    return MANEUVER_TYPES[name]!;
  }
  if (index === 0) return 1;
  if (index === count - 1) return 4;
  return 0;
}

class Untranslatable extends Error {}

function need<T>(ok: boolean, value: T): T {
  if (!ok) throw new Untranslatable();
  return value;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s !== '') : [];
}

function legShape(geometry: unknown, leg: Json): Point[] | string {
  if (Array.isArray(geometry)) {
    return geometry.map((p) =>
      need(isObject(p) && isFiniteNumber(p.lat) && isFiniteNumber(p.lon), {
        lat: (p as Json).lat as number,
        lon: (p as Json).lon as number,
      }),
    );
  }
  // Without `geometry`, the leg's own encoded shape (present only with details=polyline6).
  return need(typeof leg.polyline6 === 'string' && leg.polyline6 !== '', leg.polyline6 as string);
}

/** Step indexes are into the leg's geometry. Kept within it, as core requires. */
function shapeIndex(v: unknown, last: number): number {
  need(isFiniteNumber(v) && Number.isInteger(v) && v >= 0, null);
  return Math.min(v as number, last);
}

/** Posted limits outside this range are treated as unknown, in mph or km/h. */
const MIN_SPEED_LIMIT = 5;
const MAX_SPEED_LIMIT = 160;

/**
 * A km/h limit as the US mph sign it came from: OpenStreetMap stores "70 mph" as 113 km/h, and US
 * limits are posted in steps of 5 mph, so the nearest multiple of 5 recovers the sign exactly.
 */
export function kmhToPostedMph(kmh: number): number {
  return Math.round(kmh / 1.609344 / 5) * 5;
}

/**
 * Speed limits from `route_details` steps as shape-index spans, `{begin_shape_index,
 * end_shape_index, speed_limit, unit}`, merging neighbours with the same limit. A step without a
 * plausible `speed_limit` leaves a gap (unknown), never a guessed value.
 *
 * Geoapify does not document the unit of `speed_limit`, and it is km/h whatever `units` asks for:
 * on I-5, posted 70 mph, it returned 113 with both units=imperial and units=metric (relay smoke
 * test, 2026-12-20). So a result in miles gets the limit converted to mph with `kmhToPostedMph`.
 */
function legSpeedLimits(steps: Json[], last: number, miles: boolean): Json[] {
  const unit = miles ? 'mph' : 'km/h';
  const spans: { begin: number; end: number; limit: number }[] = [];
  let joinable = false;
  for (const step of steps) {
    const { speed_limit: limit, from_index: begin, to_index: end } = step;
    if (
      !isFiniteNumber(limit) ||
      limit < MIN_SPEED_LIMIT ||
      limit > MAX_SPEED_LIMIT ||
      !isFiniteNumber(begin) ||
      !isFiniteNumber(end) ||
      !Number.isInteger(begin) ||
      !Number.isInteger(end) ||
      begin < 0 ||
      end > last ||
      end <= begin
    ) {
      joinable = false;
      continue;
    }
    const value = miles ? kmhToPostedMph(limit) : Math.round(limit);
    const previous = spans[spans.length - 1];
    if (joinable && previous && previous.limit === value && previous.end === begin) {
      previous.end = end;
    } else {
      spans.push({ begin, end, limit: value });
    }
    joinable = true;
  }
  return spans.map((s) => ({
    begin_shape_index: s.begin,
    end_shape_index: s.end,
    speed_limit: s.limit,
    unit,
  }));
}

/**
 * Where a leg is on service roads (alleys, driveways, parking aisles), `[[begin, end], ...]` by
 * shape index, from the `road_class` of its `route_details` steps (`service_other` in the routing
 * API reference). Neighbouring steps are merged. Null when no step has a class, so the app can
 * tell "none" from "unknown".
 */
function legServiceRoads(steps: Json[], last: number): [number, number][] | null {
  if (!steps.some((s) => typeof s.road_class === 'string')) return null;
  const spans: [number, number][] = [];
  for (const { road_class: roadClass, from_index: begin, to_index: end } of steps) {
    if (roadClass !== 'service_other' || !isFiniteNumber(begin) || !isFiniteNumber(end)) continue;
    if (!Number.isInteger(begin) || !Number.isInteger(end)) continue;
    if (begin < 0 || end > last || end <= begin) continue;
    const previous = spans[spans.length - 1];
    if (previous && previous[1] === begin) previous[1] = end;
    else spans.push([begin, end]);
  }
  return spans;
}

/**
 * With `route_details`, Geoapify splits a leg's steps into road segments, and a segment where no
 * turn is needed has no `instruction`. Such a step is folded into the maneuver before it, so the
 * app gets the same maneuvers as without the details.
 */
function maneuverGroups(steps: Json[]): Json[][] {
  const groups: Json[][] = [];
  steps.forEach((step, i) => {
    const previous = groups[groups.length - 1];
    if (i > 0 && previous && !isObject(step.instruction)) previous.push(step);
    else groups.push([step]);
  });
  return groups;
}

function translateLeg(
  leg: unknown,
  geometry: unknown,
  toTripUnits: (d: number) => number,
  miles: boolean,
): Json {
  need(isObject(leg) && Array.isArray(leg.steps), null);
  const l = leg as Json & { steps: unknown[] };
  const shape = legShape(geometry, l);
  // An encoded shape's length is not known here; core checks the indexes against it.
  const last = typeof shape === 'string' ? Number.MAX_SAFE_INTEGER : shape.length - 1;
  need(typeof shape === 'string' || shape.length > 0, null);

  const steps = l.steps.map((step) => {
    need(isObject(step) && isFiniteNumber(step.distance) && isFiniteNumber(step.time), null);
    return step as Json & { distance: number; time: number };
  });
  const groups = maneuverGroups(steps);

  const maneuvers = groups.map((group, i) => {
    const s = group[0] as Json & { distance: number; time: number };
    const tail = group[group.length - 1]!;
    const instruction = isObject(s.instruction) ? s.instruction : {};
    const begin = shapeIndex(s.from_index, last);
    let distance = 0;
    let time = 0;
    for (const step of group) {
      distance += step.distance as number;
      time += step.time as number;
    }
    const m: Json = {
      type: valhallaManeuverType(instruction.type, i, groups.length),
      instruction: typeof instruction.text === 'string' ? instruction.text : '',
      begin_shape_index: begin,
      end_shape_index: Math.max(begin, shapeIndex(tail.to_index, last)),
      length: toTripUnits(distance),
      time,
    };
    const streets = strings(instruction.streets);
    if (streets.length > 0) m.street_names = streets;
    if (typeof instruction.pre_transition_instruction === 'string') {
      m.verbal_pre_transition_instruction = instruction.pre_transition_instruction;
    }
    if (typeof instruction.post_transition_instruction === 'string') {
      m.verbal_post_transition_instruction = instruction.post_transition_instruction;
    }
    return m;
  });

  const out: Json = {
    maneuvers,
    shape: typeof shape === 'string' ? shape : encodePolyline(shape, 6),
  };
  if (isFiniteNumber(l.distance) && isFiniteNumber(l.time)) {
    out.summary = { length: toTripUnits(l.distance), time: l.time };
  }
  const limits = legSpeedLimits(steps, last, miles);
  if (limits.length > 0) out.speed_limits = limits;
  const service = legServiceRoads(steps, last);
  if (service) out.service_roads = service;
  return out;
}

/**
 * Turns Geoapify's `format=json` routing result into the Valhalla response core reads: `{ trip,
 * id }`, where `trip` has `status`, `units`, `summary` and `legs` with `maneuvers` and a
 * precision-6 `shape`. Distances follow the result's `distance_units`: miles stay miles (trip
 * `units: "miles"`), meters become kilometers. With `route_details`, a leg also gets
 * `speed_limits` (see `legSpeedLimits`), which core reads into `Route.speedLimits`, and
 * `service_roads` (see `legServiceRoads`), read into `Route.serviceRoads`.
 *
 * Returns `rejected` with {@link NO_ROUTE_CODE} when there is no route in the result, and
 * `unavailable` for anything it cannot translate, so the app never gets a 200 it can't parse.
 */
export function geoapifyRouteToValhalla(text: string, id?: string): UpstreamResult {
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    return { kind: 'unavailable' };
  }
  if (!isObject(data) || !Array.isArray(data.results)) return { kind: 'unavailable' };
  const result: unknown = data.results[0];
  if (result === undefined) return { kind: 'rejected', code: NO_ROUTE_CODE };

  try {
    need(isObject(result) && Array.isArray(result.legs) && result.legs.length > 0, null);
    const r = result as Json & { legs: unknown[] };
    need(isFiniteNumber(r.distance) && isFiniteNumber(r.time), null);
    // The spec's enum is lowercase, but the docs' prose says "Miles" or "Meters": compare without
    // case, and fall back to the requested system when the value is neither.
    const distanceUnits =
      typeof r.distance_units === 'string' ? r.distance_units.toLowerCase() : undefined;
    const miles =
      distanceUnits === 'miles' || (distanceUnits !== 'meters' && r.units === 'imperial');
    const toTripUnits = (d: number): number => (miles ? d : d / 1000);
    const geometry = Array.isArray(r.geometry) ? r.geometry : [];

    const trip = {
      status: 0,
      status_message: 'Found route between points',
      units: miles ? 'miles' : 'kilometers',
      legs: r.legs.map((leg, i) => translateLeg(leg, geometry[i], toTripUnits, miles)),
      summary: { length: toTripUnits(r.distance as number), time: r.time },
    };
    return { kind: 'ok', body: JSON.stringify(id === undefined ? { trip } : { trip, id }) };
  } catch {
    return { kind: 'unavailable' };
  }
}

/**
 * Geoapify's 400 body is `{statusCode, error, message}`, with Valhalla's wording for routing
 * failures ("No path could be found for input", "No suitable edges near location"; its how-to on
 * unreachable waypoints). A message that says no route, path or road was found becomes
 * {@link NO_ROUTE_CODE}, and a Valhalla `error_code` passed through is kept. Anything else (input
 * errors, distance limits) stays without a code (the app treats that as no route too). Only the
 * sanitized `detail` of `/v1/route` carries the message out.
 */
export function geoapifyRouteErrorCode(json: unknown): number | undefined {
  if (!isObject(json)) return undefined;
  const code = json.error_code;
  if (isFiniteNumber(code) && Number.isInteger(code)) return code;
  const message = typeof json.message === 'string' ? json.message : '';
  return NO_ROUTE_PATTERN.test(message) ? NO_ROUTE_CODE : undefined;
}

const NO_ROUTE_PATTERN =
  /\bno\s+(?:\w+\s+)?(?:route|path)\b|\b(?:find|found|build|calculate)\s+(?:a\s+|any\s+)?(?:route|path)\b|\b(?:route|path)\s+(?:\w+\s+){0,3}not\s+(?:be\s+)?found\b|\bunreachable\b|\bno\s+suitable\s+edges\b|\bunconnected\s+regions\b/i;

// --- Geocoding ----------------------------------------------------------------------------------

/**
 * The Geoapify geocoding URL for an endpoint, from the parameters `forwardGeocodeParams` or
 * `reverseGeocodeParams` already checked and rounded:
 * - autocomplete and search: `text`, `bias=proximity:lon,lat` when there is a bias,
 *   `filter=countrycode:us`, `lang` (`en`, or `es` when the client asked for it), `limit` and `format=geojson`;
 * - reverse: `lat`, `lon`, `countrycodes=us`, `lang` (as above), `limit=1` and `format=geojson`
 *   (reverse takes no `filter` or `bias`).
 */
export function geoapifyGeocodeUrl(
  cfg: UpstreamConfig,
  endpoint: GeoapifyGeocodeEndpoint,
  checked: URLSearchParams,
): URL {
  const url = new URL(`${trimSlash(cfg.UPSTREAM_BASE)}/v1/geocode/${endpoint}`);
  const out = url.searchParams;
  if (endpoint === 'reverse') {
    out.set('lat', checked.get('point.lat') ?? '');
    out.set('lon', checked.get('point.lon') ?? '');
    out.set('countrycodes', COUNTRY_CODE);
    out.set('lang', checked.get('lang') === 'es' ? 'es' : 'en');
    out.set('limit', '1');
  } else {
    out.set('text', checked.get('text') ?? '');
    const lat = checked.get('focus.point.lat');
    const lon = checked.get('focus.point.lon');
    if (lat !== null && lon !== null) out.set('bias', `proximity:${lon},${lat}`);
    out.set('filter', `countrycode:${COUNTRY_CODE}`);
    out.set('lang', checked.get('lang') === 'es' ? 'es' : 'en');
    out.set('limit', String(GEOCODE_LIMIT));
  }
  out.set('format', 'geojson');
  return withKey(url, cfg);
}

/** Geoapify `result_type` to the nearest Pelias layer. */
const LAYERS: Record<string, string> = {
  amenity: 'venue',
  amenity_name: 'venue',
  building: 'address',
  street: 'street',
  postcode: 'postalcode',
  suburb: 'neighbourhood',
  district: 'borough',
  city: 'locality',
  county: 'county',
  state: 'region',
  country: 'country',
};

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

/** The app is US-only, so the trailing country adds nothing to a label. */
function usLabel(formatted: string): string {
  return formatted.replace(/,\s*United States(?: of America)?$/, '');
}

function peliasFeature(feature: unknown): Json | null {
  if (!isObject(feature) || !isObject(feature.properties)) return null;
  const props = feature.properties;
  let lat = props.lat;
  let lon = props.lon;
  if (!isFiniteNumber(lat) || !isFiniteNumber(lon)) {
    const geometry = isObject(feature.geometry) ? feature.geometry : {};
    const coords = geometry.type === 'Point' ? geometry.coordinates : undefined;
    if (!Array.isArray(coords)) return null;
    [lon, lat] = coords as unknown[];
  }
  if (!isFiniteNumber(lat) || !isFiniteNumber(lon)) return null;

  const formatted = text(props.formatted);
  const name = text(props.address_line1) ?? text(props.name) ?? formatted;
  if (!name) return null;
  const properties: Json = { name, label: formatted ? usLabel(formatted) : name };
  const id = text(props.place_id);
  if (id) properties.gid = id;
  const layer = typeof props.result_type === 'string' ? LAYERS[props.result_type] : undefined;
  if (layer) properties.layer = layer;
  const category = text(props.category);
  if (category) properties.category = [category];
  return { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties };
}

/**
 * Turns a Geoapify GeoJSON geocoding result into the Pelias-like FeatureCollection core reads:
 * Point features with `name`, `label`, `gid`, `layer` and `category`. Everything else (the echoed
 * query, ranks, time zones, raw address parts) is dropped.
 */
export function geoapifyGeocodeToPelias(body: string): UpstreamResult {
  let data: unknown;
  try {
    data = JSON.parse(body) as unknown;
  } catch {
    return { kind: 'unavailable' };
  }
  if (!isObject(data) || !Array.isArray(data.features)) return { kind: 'unavailable' };
  const features = data.features.map(peliasFeature).filter((f): f is Json => f !== null);
  return { kind: 'ok', body: JSON.stringify({ type: 'FeatureCollection', features }) };
}

// --- Places (category search) ------------------------------------------------------------------

/**
 * Results per category search. Geoapify charges 1 credit per 20 places returned, so 20 keeps a
 * search at 1 credit.
 */
export const PLACES_LIMIT = 20;

/** Search radius around the (rounded) point. Wide enough for gas or EV charging off a highway. */
export const PLACES_RADIUS_METERS = 10_000;

/**
 * The app's place categories to Geoapify Places categories (all in the Places API OpenAPI spec's
 * `PlaceCategory` enum, Dec 2026). Categories are hierarchical, so a parent includes its children
 * (`catering.cafe` includes coffee shops).
 */
export const GEOAPIFY_PLACE_CATEGORIES: Record<PlaceCategory, string> = {
  gas: 'service.vehicle.fuel',
  food: 'catering.restaurant,catering.fast_food',
  coffee: 'catering.cafe',
  ev_charging: 'service.vehicle.charging_station',
  parking: 'parking.cars',
  groceries: 'commercial.supermarket',
};

/**
 * The Geoapify Places GET for a category search, from the parameters `placesParams` already
 * checked and rounded: `categories` from {@link GEOAPIFY_PLACE_CATEGORIES},
 * `filter=circle:lon,lat,radius` ({@link PLACES_RADIUS_METERS}), `bias=proximity:lon,lat` (nearest
 * first), `limit` ({@link PLACES_LIMIT}) and `lang=en`. The Places API has no reliable country
 * filter yet (its docs mark `countrycode` "coming soon"), so the US restriction is applied to the
 * answer in {@link geoapifyPlacesToPelias}.
 */
export function geoapifyPlacesUrl(cfg: UpstreamConfig, checked: URLSearchParams): URL {
  const url = new URL(`${trimSlash(cfg.UPSTREAM_BASE)}/v2/places`);
  const out = url.searchParams;
  const category = checked.get('category') as PlaceCategory;
  const lat = checked.get('lat') ?? '';
  const lon = checked.get('lon') ?? '';
  out.set('categories', GEOAPIFY_PLACE_CATEGORIES[category]);
  out.set('filter', `circle:${lon},${lat},${PLACES_RADIUS_METERS}`);
  out.set('bias', `proximity:${lon},${lat}`);
  out.set('limit', String(PLACES_LIMIT));
  out.set('lang', checked.get('lang') === 'es' ? 'es' : 'en');
  return withKey(url, cfg);
}

/**
 * Turns a Geoapify Places answer into the Pelias-like FeatureCollection core reads, like
 * {@link geoapifyGeocodeToPelias}, keeping only places in the US (`country_code` "us") and
 * tagging each with the app's `category`. Everything else (raw OSM tags, contact details, the
 * distance from the rounded point) is dropped; the app measures distance on the phone.
 */
export function geoapifyPlacesToPelias(body: string, category: string): UpstreamResult {
  let data: unknown;
  try {
    data = JSON.parse(body) as unknown;
  } catch {
    return { kind: 'unavailable' };
  }
  if (!isObject(data) || !Array.isArray(data.features)) return { kind: 'unavailable' };
  const features = data.features
    .filter(
      (f) =>
        isObject(f) &&
        isObject(f.properties) &&
        typeof f.properties.country_code === 'string' &&
        f.properties.country_code.toLowerCase() === COUNTRY_CODE,
    )
    .map(peliasFeature)
    .filter((f): f is Json => f !== null)
    .map((f) => ({ ...f, properties: { ...(f.properties as Json), category: [category] } }));
  return { kind: 'ok', body: JSON.stringify({ type: 'FeatureCollection', features }) };
}

// --- Place name search -------------------------------------------------------------------------

/**
 * Search radius for a place by name. Wider than category search: someone looking for a friend's
 * shop by name may be across town. The cost is per 20 results, not per area.
 */
export const PLACE_NAME_RADIUS_METERS = 50_000;

/**
 * The Places API needs `categories` even with `name`, so a name search covers the top-level
 * categories of places people look up by name (businesses, services, venues), all from the
 * Places docs' category list (Dec 2026). Roads, land, water and boundaries are left out.
 */
export const GEOAPIFY_NAME_CATEGORIES = [
  'accommodation',
  'activity',
  'amenity',
  'catering',
  'childcare',
  'commercial',
  'education',
  'entertainment',
  'healthcare',
  'leisure',
  'office',
  'pet',
  'production',
  'religion',
  'rental',
  'service',
  'sport',
  'tourism',
].join(',');

/**
 * The Geoapify Places GET for a name search, from `placeNameParams`: the categories above,
 * `name` (the search text), a {@link PLACE_NAME_RADIUS_METERS} circle and proximity bias around
 * the rounded point, {@link PLACES_LIMIT} results (1 credit) and `lang`. US-only filtering is done
 * on the answer, as for category search.
 */
export function geoapifyPlaceNameUrl(cfg: UpstreamConfig, checked: URLSearchParams): URL {
  const url = new URL(`${trimSlash(cfg.UPSTREAM_BASE)}/v2/places`);
  const out = url.searchParams;
  const lat = checked.get('lat') ?? '';
  const lon = checked.get('lon') ?? '';
  out.set('categories', GEOAPIFY_NAME_CATEGORIES);
  out.set('name', checked.get('text') ?? '');
  out.set('filter', `circle:${lon},${lat},${PLACE_NAME_RADIUS_METERS}`);
  out.set('bias', `proximity:${lon},${lat}`);
  out.set('limit', String(PLACES_LIMIT));
  out.set('lang', checked.get('lang') === 'es' ? 'es' : 'en');
  return withKey(url, cfg);
}

function usFeatures(data: Json & { features: unknown[] }): unknown[] {
  return data.features.filter(
    (f) =>
      isObject(f) &&
      isObject(f.properties) &&
      typeof f.properties.country_code === 'string' &&
      f.properties.country_code.toLowerCase() === COUNTRY_CODE,
  );
}

/**
 * A Places name-search answer as Pelias-like features, US only, each with its most specific
 * Geoapify category (the last of `categories`, e.g. `catering.cafe`), the same kind of value a
 * geocoded business carries, so the app treats both alike.
 */
export function geoapifyPlaceNameToPelias(body: string): UpstreamResult {
  let data: unknown;
  try {
    data = JSON.parse(body) as unknown;
  } catch {
    return { kind: 'unavailable' };
  }
  if (!isObject(data) || !Array.isArray(data.features)) return { kind: 'unavailable' };
  const features = usFeatures(data as Json & { features: unknown[] }).flatMap((f) => {
    const feature = peliasFeature(f);
    if (!feature) return [];
    const categories = strings((f as Json & { properties: Json }).properties.categories);
    const specific = categories.reduce<string | undefined>(
      (best, c) => (best === undefined || c.length > best.length ? c : best),
      undefined,
    );
    const properties: Json = { ...(feature.properties as Json) };
    delete properties.layer;
    if (specific) properties.category = [specific];
    return [{ ...feature, properties }];
  });
  return { kind: 'ok', body: JSON.stringify({ type: 'FeatureCollection', features }) };
}

// --- Speed limit (map matching) -----------------------------------------------------------------

/**
 * Trace times go to Geoapify counted from this instant (2000-01-01T00:00:00Z), not from the real
 * clock: map matching needs the intervals between fixes, not the time of day.
 */
export const TRACE_EPOCH = Date.UTC(2000, 0, 1);

/** The last point counts as on a road only when Geoapify moved it at most this far. */
export const MAX_MATCH_DISTANCE_METERS = 35;

/**
 * Match types that put a waypoint on a road. `merged` (folded into a neighbouring point, as close
 * fixes can be) still carries its own leg and step; only `unmatched` is off every road.
 */
const ON_ROAD = new Set(['matched', 'interpolated', 'merged']);

/**
 * The Geoapify Map Matching POST (`/v1/mapmatching`, docs Dec 2026) for a trace `sanitizeTrace`
 * already checked: `{ mode: "drive", waypoints: [{ location: [lon, lat], timestamp?, bearing? }] }`.
 * Times become ISO timestamps from {@link TRACE_EPOCH}. Costs 1 credit (1 per 100 waypoints, and
 * a trace has at most 8). No `geocode_step_address` (1 credit per step) or OSM tags.
 */
export function geoapifyMapMatchingRequest(
  cfg: UpstreamConfig,
  trace: readonly TracePoint[],
): { url: URL; body: string } {
  const url = withKey(new URL(`${trimSlash(cfg.UPSTREAM_BASE)}/v1/mapmatching`), cfg);
  const waypoints = trace.map((p) => {
    const w: Json = { location: [p.lon, p.lat] };
    if (p.t !== undefined) w.timestamp = new Date(TRACE_EPOCH + p.t * 1000).toISOString();
    if (p.bearing !== undefined) w.bearing = p.bearing;
    return w;
  });
  return { url, body: JSON.stringify({ mode: 'drive', waypoints }) };
}

function lonLatPoints(v: unknown): Point[] | null {
  if (!Array.isArray(v)) return null;
  const out: Point[] = [];
  for (const c of v) {
    if (!Array.isArray(c) || !isFiniteNumber(c[0]) || !isFiniteNumber(c[1])) return null;
    out.push({ lat: c[1], lon: c[0] });
  }
  return out;
}

/**
 * The step of the trace's last point, from Map Matching's answer: the matched waypoint with the
 * highest `original_index` must be that last point (`lastIndex`), on a road (`matched`,
 * `interpolated` or `merged`) and within {@link MAX_MATCH_DISTANCE_METERS}; its `leg_index` and `step_index`
 * pick the step, and the step's `from_index`..`to_index` of that leg's line in the
 * `MultiLineString` are its road. Null when anything is missing or out of range.
 */
function lastStep(data: unknown, lastIndex: number): { step: Json; shape: Point[] } | null {
  if (!isObject(data) || !Array.isArray(data.features)) return null;
  const feature: unknown = data.features[0];
  if (!isObject(feature) || !isObject(feature.properties)) return null;
  const { waypoints, legs } = feature.properties;
  if (!Array.isArray(waypoints) || !Array.isArray(legs)) return null;
  const last = waypoints.find((w) => isObject(w) && w.original_index === lastIndex);
  if (
    !isObject(last) ||
    typeof last.match_type !== 'string' ||
    !ON_ROAD.has(last.match_type) ||
    (isFiniteNumber(last.match_distance) && last.match_distance > MAX_MATCH_DISTANCE_METERS) ||
    !Number.isInteger(last.leg_index) ||
    !Number.isInteger(last.step_index)
  ) {
    return null;
  }
  const leg: unknown = legs[last.leg_index as number];
  if (!isObject(leg) || !Array.isArray(leg.steps)) return null;
  const step: unknown = leg.steps[last.step_index as number];
  if (!isObject(step)) return null;
  const geometry = isObject(feature.geometry) ? feature.geometry : {};
  const lines = geometry.type === 'MultiLineString' ? geometry.coordinates : undefined;
  const line = Array.isArray(lines) ? lonLatPoints(lines[last.leg_index as number]) : null;
  const from = step.from_index;
  const to = step.to_index;
  if (
    !line ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    (from as number) < 0 ||
    (to as number) < (from as number) ||
    (to as number) >= line.length
  ) {
    return null;
  }
  return { step, shape: line.slice(from as number, (to as number) + 1) };
}

/**
 * Turns a Map Matching answer into what the app reads:
 * `{ speed_limit, unit: "mph", road_class?, shape? }`, for the step the trace's last point is on.
 * `speed_limit` is the posted US limit (Geoapify's km/h value through {@link kmhToPostedMph},
 * like route speed limits), or null when the step has none or an implausible one; `shape` is the
 * step's matched stretch as a precision-6 polyline, so the app can keep the limit while it stays
 * on that road. When the last point matched no road, only `{ speed_limit: null, unit: "mph" }`:
 * no limit, never a guess. Street names, speeds, OSM ids and the matched points are dropped.
 */
export function geoapifyMapMatchToSpeedLimit(text: string, lastIndex: number): UpstreamResult {
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    return { kind: 'unavailable' };
  }
  if (!isObject(data) || !Array.isArray(data.features)) return { kind: 'unavailable' };
  const found = lastStep(data, lastIndex);
  if (!found) return { kind: 'ok', body: JSON.stringify({ speed_limit: null, unit: 'mph' }) };
  const { step, shape } = found;
  const limit = step.speed_limit;
  const plausible = isFiniteNumber(limit) && limit >= MIN_SPEED_LIMIT && limit <= MAX_SPEED_LIMIT;
  const out: Json = { speed_limit: plausible ? kmhToPostedMph(limit) : null, unit: 'mph' };
  if (typeof step.road_class === 'string' && /^[a-z_]{1,32}$/.test(step.road_class)) {
    out.road_class = step.road_class;
  }
  out.shape = encodePolyline(shape, 6);
  return { kind: 'ok', body: JSON.stringify(out) };
}
