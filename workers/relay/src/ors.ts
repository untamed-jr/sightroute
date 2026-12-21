/**
 * Routing failover to openrouteservice, hosted by HeiGIT (https://giscience.github.io/openrouteservice/,
 * API reference v10, and its source `RoutingService.java` / `ApiService.java`, read Dec 2026). Used
 * only when Geoapify is out of credits or down (`failover.ts`), and only with `ORS_API_KEY` set.
 * Standard plan: about 2,000 directions a day, 40 a minute.
 *
 * The app's sanitized Valhalla body becomes a `POST /v2/directions/driving-car/geojson` (key in the
 * `Authorization` header, never the URL), and the GeoJSON route comes back as the Valhalla `trip`
 * core's `parseValhallaResponse` reads.
 *
 * Privacy routes: each excluded camera point becomes a {@link AVOID_SQUARE_METERS} square in
 * `options.avoid_polygons`. The hosted API's limits (openrouteservice.org/restrictions, and the
 * checks in its source) are 200 km² and 20 km extent per polygon, which tiny squares never reach,
 * and at most {@link ORS_MAX_AVOID_DISTANCE_METERS} of route with avoid areas, measured as the
 * straight lines between consecutive waypoints. A request past a limit is refused here with the
 * app's normal "busy" answer, before calling: the avoids are never dropped, so a Privacy route
 * never quietly becomes a route that does not avoid cameras.
 *
 * Speed limits: openrouteservice has no `maxspeed` extra info (its `extra_info` enum lists
 * steepness, suitability, surface, waycategory, waytype, tollways, traildifficulty, osmid,
 * roadaccessrestrictions, countryinfo, green, noise, csv and shadow), so a backup route has none.
 */

import { AVOID_DECIMALS, NO_ROUTE_CODE } from './geoapify';
import { encodePolyline, type Point } from './polyline';
import { MAX_EXCLUDE_LOCATIONS } from './sanitize';
import { requestUpstream, type UpstreamResult } from './upstream';

export const ORS_ROUTE_URL =
  'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson';

/** "Maximum distance (with avoid areas): 150 km", measured as openrouteservice does. */
export const ORS_MAX_AVOID_DISTANCE_METERS = 150_000;
/** Refused a little early, so rounding on either side never turns into its 400. */
const AVOID_DISTANCE_MARGIN = 0.99;
/** One square per excluded point; the relay accepts no more points than this anyway. */
export const ORS_MAX_AVOID_POLYGONS = MAX_EXCLUDE_LOCATIONS;
/**
 * Side of the square around each excluded point. The app sends the point on its route's line
 * beside each camera (core's planner), so a small square covers that road and little else.
 */
export const AVOID_SQUARE_METERS = 20;

/** openrouteservice's "no route" (2009) and "point not found" (2010) internal codes, sent with 404. */
const NO_ROUTE_ERRORS = new Set([2009, 2010]);

const WAYPOINT_DECIMALS = 6;
const EARTH_RADIUS_METERS = 6_371_000;
const METERS_PER_DEGREE = 111_320;

/**
 * Languages openrouteservice instructions come in (`APIEnums.Languages`, primary subtags, as far as
 * they were read). The app only ever sends English or Spanish.
 */
const ORS_LANGS = new Set([
  'cs',
  'da',
  'de',
  'en',
  'eo',
  'es',
  'eu',
  'fi',
  'fr',
  'gr',
  'he',
  'hu',
  'id',
  'it',
  'ja',
  'lt',
  'lv',
  'nb',
  'ne',
  'nl',
]);

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function round(v: number, decimals: number): number {
  const f = 10 ** decimals;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

function points(value: unknown): (Point & Json)[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (p): p is Point & Json => isObject(p) && isFiniteNumber(p.lat) && isFiniteNumber(p.lon),
  );
}

function options(body: Json): Json {
  return isObject(body.directions_options) ? body.directions_options : {};
}

function miles(body: Json): boolean {
  return (options(body).units ?? body.units) === 'miles';
}

/** A BCP 47 tag to an openrouteservice language: its primary subtag, else `en`. */
export function orsLanguage(tag: unknown): string {
  if (typeof tag !== 'string') return 'en';
  const primary = tag.split('-')[0]?.toLowerCase() ?? '';
  return ORS_LANGS.has(primary) ? primary : 'en';
}

function haversineMeters(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** openrouteservice's "approximated route distance": straight lines between consecutive stops. */
export function straightLineMeters(locations: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < locations.length; i++)
    total += haversineMeters(locations[i - 1]!, locations[i]!);
  return total;
}

/**
 * One closed square ring per excluded point, {@link AVOID_SQUARE_METERS} on a side, counter-
 * clockwise as GeoJSON asks. Points are deduplicated at `AVOID_DECIMALS`, as for Geoapify.
 */
export function avoidSquares(excludes: unknown): number[][][][] {
  const seen = new Set<string>();
  const squares: number[][][][] = [];
  const half = AVOID_SQUARE_METERS / 2;
  for (const p of points(excludes)) {
    const lat = round(p.lat, AVOID_DECIMALS);
    const lon = round(p.lon, AVOID_DECIMALS);
    const key = `${lat},${lon}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const dLat = half / METERS_PER_DEGREE;
    const dLon = half / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
    const [s, n, w, e] = [lat - dLat, lat + dLat, lon - dLon, lon + dLon].map((v) =>
      round(v, 7),
    ) as [number, number, number, number];
    squares.push([
      [
        [w, s],
        [e, s],
        [e, n],
        [w, n],
        [w, s],
      ],
    ]);
  }
  return squares;
}

/** Valhalla `auto` costing options set to 0 → openrouteservice `avoid_features`. */
const ROAD_AVOIDS: ReadonlyArray<readonly [key: string, feature: string]> = [
  ['use_tolls', 'tollways'],
  ['use_highways', 'highways'],
  ['use_ferry', 'ferries'],
];

export type OrsRequest = { kind: 'request'; body: string } | { kind: 'refused' };

/**
 * The openrouteservice request for a sanitized Valhalla body: `coordinates` as `[lon, lat]`,
 * turn-by-turn `instructions`, `language`, `units` (`mi` or `km`), and `options` with the road
 * `avoid_features` and the excluded points as `avoid_polygons`. Not sent: headings (they need
 * `optimized: false`, which is slower), alternates, speed limits. `refused` when the avoids would
 * break the hosted API's limits.
 */
export function orsRouteRequest(body: Json): OrsRequest {
  const locations = points(body.locations);
  const out: Json = {
    coordinates: locations.map((p) => [
      round(p.lon, WAYPOINT_DECIMALS),
      round(p.lat, WAYPOINT_DECIMALS),
    ]),
    instructions: true,
    language: orsLanguage(options(body).language ?? body.language),
    units: miles(body) ? 'mi' : 'km',
  };
  const opts: Json = {};
  const auto =
    isObject(body.costing_options) && isObject(body.costing_options.auto)
      ? body.costing_options.auto
      : {};
  const features = ROAD_AVOIDS.filter(([key]) => auto[key] === 0).map(([, f]) => f);
  if (features.length > 0) opts.avoid_features = features;
  const squares = avoidSquares(body.exclude_locations);
  if (squares.length > 0) {
    if (squares.length > ORS_MAX_AVOID_POLYGONS) return { kind: 'refused' };
    if (straightLineMeters(locations) > ORS_MAX_AVOID_DISTANCE_METERS * AVOID_DISTANCE_MARGIN) {
      return { kind: 'refused' };
    }
    opts.avoid_polygons = { type: 'MultiPolygon', coordinates: squares };
  }
  if (Object.keys(opts).length > 0) out.options = opts;
  return { kind: 'request', body: JSON.stringify(out) };
}

// --- Response -----------------------------------------------------------------------------------

/** openrouteservice instruction types ("Instruction Types" table) to Valhalla maneuver types. */
const MANEUVER_TYPES: Record<number, number> = {
  0: 15, // Left
  1: 10, // Right
  2: 14, // Sharp left
  3: 11, // Sharp right
  4: 16, // Slight left
  5: 9, // Slight right
  6: 8, // Straight → Continue
  7: 26, // Enter roundabout
  8: 27, // Exit roundabout
  9: 13, // U-turn (left, as in the US)
  10: 4, // Goal → Destination
  11: 1, // Depart → Start
  12: 24, // Keep left → Stay left
  13: 23, // Keep right → Stay right
};

const DEPART = 11;
const GOAL = 10;
const CONTINUE = 8;

export function orsManeuverType(type: unknown): number {
  return typeof type === 'number' && Object.hasOwn(MANEUVER_TYPES, type)
    ? MANEUVER_TYPES[type]!
    : 0;
}

class Untranslatable extends Error {}

function need(ok: boolean): void {
  if (!ok) throw new Untranslatable();
}

function index(v: unknown, max: number): number {
  need(isFiniteNumber(v) && Number.isInteger(v) && v >= 0 && v <= max);
  return v as number;
}

/** Indexes of the locations a leg ends at: every `break` stop and the destination. */
function legEnds(locations: unknown, count: number): number[] {
  const list = Array.isArray(locations) ? locations : [];
  const ends: number[] = [];
  for (let i = 1; i < count; i++) {
    const l: unknown = list[i];
    const passThrough = i < count - 1 && isObject(l) && (l.type === 'via' || l.type === 'through');
    if (!passThrough) ends.push(i);
  }
  return ends;
}

interface Step {
  distance: number;
  duration: number;
  type: unknown;
  instruction: string;
  name?: string;
  from: number;
  to: number;
}

function readStep(v: unknown, last: number): Step {
  need(isObject(v));
  const s = v as Json;
  need(isFiniteNumber(s.distance) && isFiniteNumber(s.duration) && Array.isArray(s.way_points));
  const [from, to] = s.way_points as unknown[];
  const begin = index(from, last);
  const end = index(to, last);
  need(end >= begin);
  const name = typeof s.name === 'string' && s.name !== '' && s.name !== '-' ? s.name : undefined;
  return {
    distance: s.distance as number,
    duration: s.duration as number,
    type: s.type,
    instruction: typeof s.instruction === 'string' ? s.instruction : '',
    ...(name ? { name } : {}),
    from: begin,
    to: end,
  };
}

/**
 * Turns openrouteservice's GeoJSON directions answer into the Valhalla response core reads,
 * `{ trip, id }`, like `geoapifyRouteToValhalla`. openrouteservice gives one segment per pair of
 * waypoints, with step `way_points` indexing the whole line; a leg is the segments up to the next
 * `break` stop, its shape that stretch of the line, and its maneuver indexes rebased onto it. A
 * `via` stop's arrival is dropped and its departure becomes "continue". Distances are in the
 * requested units (`mi` stays miles, `km` kilometers). No speed limits.
 *
 * `unavailable` for anything it cannot translate, never a 200 the app cannot parse.
 */
export function orsRouteToValhalla(text: string, request: Json, id?: string): UpstreamResult {
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    return { kind: 'unavailable' };
  }
  try {
    need(isObject(data) && Array.isArray(data.features));
    const feature: unknown = (data as Json & { features: unknown[] }).features[0];
    if (feature === undefined) return { kind: 'rejected', code: NO_ROUTE_CODE };
    need(isObject(feature) && isObject(feature.properties) && isObject(feature.geometry));
    const props = (feature as Json & { properties: Json }).properties;
    const geometry = (feature as Json & { geometry: Json }).geometry;
    need(geometry.type === 'LineString' && Array.isArray(geometry.coordinates));
    const line: Point[] = (geometry.coordinates as unknown[]).map((c) => {
      need(Array.isArray(c) && isFiniteNumber(c[0]) && isFiniteNumber(c[1]));
      return { lat: (c as number[])[1]!, lon: (c as number[])[0]! };
    });
    need(line.length > 0);
    const last = line.length - 1;
    need(Array.isArray(props.segments) && Array.isArray(props.way_points));
    const segments = props.segments as unknown[];
    const wayPoints = (props.way_points as unknown[]).map((w) => index(w, last));
    need(segments.length > 0 && wayPoints.length === segments.length + 1);

    const inMiles = miles(request);
    const ends = legEnds(request.locations, wayPoints.length);
    need(ends[ends.length - 1] === segments.length);

    const legs: Json[] = [];
    let first = 0;
    for (const end of ends) {
      const start = wayPoints[first]!;
      const stop = wayPoints[end]!;
      need(stop >= start);
      const maneuvers: Json[] = [];
      let length = 0;
      let time = 0;
      for (let s = first; s < end; s++) {
        const seg: unknown = segments[s];
        need(isObject(seg) && Array.isArray((seg as Json).steps));
        const segment = seg as Json & { steps: unknown[] };
        if (isFiniteNumber(segment.distance)) length += segment.distance;
        if (isFiniteNumber(segment.duration)) time += segment.duration;
        for (const raw of segment.steps) {
          const step = readStep(raw, last);
          // A via stop: no arrival there, and the way on from it is a "continue".
          if (step.type === GOAL && s < end - 1) continue;
          const type = step.type === DEPART && s > first ? CONTINUE : orsManeuverType(step.type);
          need(step.from >= start && step.to <= stop);
          const m: Json = {
            type,
            instruction: step.instruction,
            begin_shape_index: step.from - start,
            end_shape_index: step.to - start,
            length: step.distance,
            time: step.duration,
          };
          if (step.name) m.street_names = [step.name];
          maneuvers.push(m);
        }
      }
      need(maneuvers.length > 0);
      legs.push({
        maneuvers,
        shape: encodePolyline(line.slice(start, stop + 1), 6),
        summary: { length, time },
      });
      first = end;
    }

    const summary = isObject(props.summary) ? props.summary : {};
    const trip = {
      status: 0,
      status_message: 'Found route between points',
      units: inMiles ? 'miles' : 'kilometers',
      legs,
      summary: {
        length: isFiniteNumber(summary.distance) ? summary.distance : 0,
        time: isFiniteNumber(summary.duration) ? summary.duration : 0,
      },
    };
    return { kind: 'ok', body: JSON.stringify(id === undefined ? { trip } : { trip, id }) };
  } catch {
    return { kind: 'unavailable' };
  }
}

function errorCode(text: string): number | undefined {
  try {
    const json = JSON.parse(text) as unknown;
    if (isObject(json) && isObject(json.error) && isFiniteNumber(json.error.code)) {
      return json.error.code;
    }
  } catch {
    // Not JSON: no code.
  }
  return undefined;
}

/**
 * Asks openrouteservice for the route, if `take` allows it, and classifies the answer: 2xx is translated; 400 or 404
 * with "route could not be found" (2009) or "point not found" (2010) is Valhalla's no-route;
 * anything else (limits exceeded, 413, 429, 5xx, a timeout, a refusal here) is `unavailable`, the
 * app's "busy", never no-route. The error body never leaves this function.
 */
export async function callOrs(
  key: string,
  body: Json,
  id: string | undefined,
  timeoutMs: number,
  take: () => boolean = () => true,
): Promise<UpstreamResult> {
  const request = orsRouteRequest(body);
  // Refused requests cost nothing; `take` (the rate limit) counts only what is sent.
  if (request.kind === 'refused' || !take()) return { kind: 'unavailable' };
  const raw = await requestUpstream(new URL(ORS_ROUTE_URL), request.body, {
    headers: { accept: 'application/geo+json, application/json', authorization: key },
    timeoutMs,
  });
  if (raw.kind === 'failed') return { kind: 'unavailable' };
  if (raw.status >= 200 && raw.status < 300) return orsRouteToValhalla(raw.text, body, id);
  if (raw.status === 400 || raw.status === 404) {
    const code = errorCode(raw.text);
    if (code !== undefined && NO_ROUTE_ERRORS.has(code)) {
      return { kind: 'rejected', code: NO_ROUTE_CODE };
    }
  }
  return { kind: 'unavailable' };
}
