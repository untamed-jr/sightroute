import { decodePolyline } from './polyline';
import type {
  LatLng,
  Maneuver,
  ManeuverType,
  RoadAvoid,
  Route,
  RouteLeg,
  RouteRequest,
  ServiceRoadSpan,
  SpeedLimitSpan,
  SpeedUnit,
} from './types';

const METERS_PER_MILE = 1609.344;
const METERS_PER_KM = 1000;
const INVALID = 'Invalid Valhalla response';

/** Valhalla returned an error body (for example 442 "No path could be found for input"). */
export class ValhallaError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.name = 'ValhallaError';
    this.code = code;
  }
  /** True when Valhalla could not find a route (see `isValhallaNoRouteCode`). */
  get noRoute(): boolean {
    return isValhallaNoRouteCode(this.code);
  }
}

/**
 * Whether a Valhalla `error_code` means "no route for these points" rather than a bad request or
 * an outage: 170 (locations in unconnected regions), 171 (no suitable road near a location) and
 * 440–449 (path errors, such as 442 "No path could be found for input"). The relay forwards these
 * as `400 {error: "upstream_rejected", code}`.
 */
export function isValhallaNoRouteCode(code: number): boolean {
  return code === 170 || code === 171 || (code >= 440 && code <= 449);
}

function trim6(p: LatLng): LatLng {
  return { lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6 };
}

/**
 * How far, in degrees, a road's direction may differ from `originHeading` and still be taken as
 * the one the driver is on. Valhalla's own default; GPS course is noisy, so not tighter.
 */
export const ORIGIN_HEADING_TOLERANCE = 60;

/** A heading Valhalla accepts: a whole number of degrees in [0, 360), or null when unknown. */
function validHeading(heading: number | undefined): number | null {
  if (heading === undefined || !Number.isFinite(heading) || heading < 0 || heading >= 360) {
    return null;
  }
  return Math.round(heading) % 360;
}

/** Valhalla `auto` costing options that, set to 0, avoid each road feature. */
const AVOID_COSTING: Record<RoadAvoid, string> = {
  tolls: 'use_tolls',
  highways: 'use_highways',
  ferries: 'use_ferry',
};

/**
 * Builds a Valhalla `/route` request body. Units and language are sent top-level (current Valhalla)
 * and in `directions_options` (older deployments, and what the relay reads for Geoapify). `via`
 * points go in as `type: "via"` (no new leg), then `stops` as `type: "break"` (one leg each).
 * `alternates` is omitted on multipoint routes, which Valhalla doesn't support. A valid `originHeading` goes on the origin as `heading` with
 * {@link ORIGIN_HEADING_TOLERANCE}. Each road feature in `avoid` becomes
 * `costing_options.auto.use_tolls` / `use_highways` / `use_ferry` set to 0 (Valhalla's "avoid if
 * at all possible"); with nothing to avoid, `costing_options` is left out.
 */
export function buildValhallaRequest(req: RouteRequest): Record<string, unknown> {
  const units = req.units === 'metric' ? 'kilometers' : 'miles';
  const language = req.language ?? 'en-US';
  const via = req.via ?? [];
  const stops = req.stops ?? [];
  const heading = validHeading(req.originHeading);
  const origin: Record<string, unknown> = { ...trim6(req.origin), type: 'break' };
  if (heading !== null) {
    origin.heading = heading;
    origin.heading_tolerance = ORIGIN_HEADING_TOLERANCE;
  }
  const body: Record<string, unknown> = {
    locations: [
      origin,
      ...via.map((p) => ({ ...trim6(p), type: 'via' })),
      ...stops.map((p) => ({ ...trim6(p), type: 'break' })),
      { ...trim6(req.destination), type: 'break' },
    ],
    costing: 'auto',
    units,
    language,
    directions_options: { units, language },
    id: 'sightroute',
  };
  if (req.alternates && req.alternates > 0 && via.length === 0 && stops.length === 0) {
    body.alternates = Math.floor(req.alternates);
  }
  if (req.excludeLocations && req.excludeLocations.length > 0) {
    body.exclude_locations = req.excludeLocations.map(trim6);
  }
  // Not a Valhalla option: the relay reads it and asks Geoapify for road details.
  if (req.speedLimits) body.speed_limits = true;
  // Likewise the relay's own; one that doesn't know it ignores it.
  if (req.roadClasses) body.road_classes = true;
  const auto: Record<string, number> = {};
  for (const feature of req.avoid ?? []) {
    const key = AVOID_COSTING[feature];
    if (key) auto[key] = 0;
  }
  if (Object.keys(auto).length > 0) body.costing_options = { auto };
  return body;
}

/**
 * Valhalla's integer maneuver types (see the Valhalla turn-by-turn API reference) mapped to ours.
 * Ramp, exit, fork and merge lose their side; the instruction text still carries it.
 */
const MANEUVER_TYPES: Record<number, ManeuverType> = {
  0: 'other', // kNone
  1: 'depart', // kStart
  2: 'depart', // kStartRight
  3: 'depart', // kStartLeft
  4: 'arrive', // kDestination
  5: 'arrive', // kDestinationRight
  6: 'arrive', // kDestinationLeft
  7: 'straight', // kBecomes
  8: 'straight', // kContinue
  9: 'slight_right', // kSlightRight
  10: 'right', // kRight
  11: 'sharp_right', // kSharpRight
  12: 'uturn', // kUturnRight
  13: 'uturn', // kUturnLeft
  14: 'sharp_left', // kSharpLeft
  15: 'left', // kLeft
  16: 'slight_left', // kSlightLeft
  17: 'ramp', // kRampStraight
  18: 'ramp', // kRampRight
  19: 'ramp', // kRampLeft
  20: 'exit', // kExitRight
  21: 'exit', // kExitLeft
  22: 'fork', // kStayStraight
  23: 'fork', // kStayRight
  24: 'fork', // kStayLeft
  25: 'merge', // kMerge
  26: 'roundabout', // kRoundaboutEnter
  27: 'roundabout', // kRoundaboutExit
  // 28–36: ferry and transit; 39–43: elevator, steps, escalator, building → 'other'
  37: 'merge', // kMergeRight
  38: 'merge', // kMergeLeft
};

export function mapValhallaManeuverType(code: number): ManeuverType {
  return MANEUVER_TYPES[code] ?? 'other';
}

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(INVALID);
  return v;
}

function optString(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function unitFactor(units: unknown): number {
  return units === 'miles' || units === 'mi' ? METERS_PER_MILE : METERS_PER_KM;
}

/** Posted limits outside this range (in either unit) are treated as unknown. */
const MIN_SPEED_LIMIT = 5;
const MAX_SPEED_LIMIT = 160;

const SPEED_UNITS: Record<string, SpeedUnit> = {
  mph: 'mph',
  'km/h': 'kmh',
  kmh: 'kmh',
  kph: 'kmh',
};

/**
 * A leg's `speed_limits` (a Sightroute extension the relay adds; Valhalla's own `/route` has no
 * such field): `[{ begin_shape_index, end_shape_index, speed_limit, unit }]`, indexes into the
 * leg's shape and `unit` `"mph"` or `"km/h"`. Entries that are malformed, out of the leg or
 * implausible are dropped, never failing the route: a missing limit only hides the sign.
 */
function parseSpeedLimits(value: unknown, offset: number, legLength: number): SpeedLimitSpan[] {
  if (!Array.isArray(value)) return [];
  const out: SpeedLimitSpan[] = [];
  for (const entry of value) {
    if (!isObject(entry)) continue;
    const { begin_shape_index: begin, end_shape_index: end, speed_limit: limit } = entry;
    const unit = typeof entry.unit === 'string' ? SPEED_UNITS[entry.unit] : undefined;
    if (
      !unit ||
      typeof begin !== 'number' ||
      typeof end !== 'number' ||
      typeof limit !== 'number' ||
      !Number.isInteger(begin) ||
      !Number.isInteger(end) ||
      !Number.isFinite(limit) ||
      begin < 0 ||
      end <= begin ||
      end >= legLength ||
      limit < MIN_SPEED_LIMIT ||
      limit > MAX_SPEED_LIMIT
    ) {
      continue;
    }
    const span = {
      beginShapeIndex: begin + offset,
      endShapeIndex: end + offset,
      value: limit,
      unit,
    };
    // Keep them in order and apart; an entry that overlaps the one before is dropped.
    const prev = out[out.length - 1];
    if (prev && span.beginShapeIndex < prev.endShapeIndex) continue;
    out.push(span);
  }
  return out;
}

/**
 * A leg's `service_roads` (another Sightroute extension the relay adds): `[[begin, end], ...]`,
 * indexes into the leg's shape. Null when the leg has none, so the road classes are unknown; bad
 * entries are dropped, never failing the route.
 */
function parseServiceRoads(
  value: unknown,
  offset: number,
  legLength: number,
): ServiceRoadSpan[] | null {
  if (!Array.isArray(value)) return null;
  const out: ServiceRoadSpan[] = [];
  let previousEnd = 0;
  for (const entry of value) {
    if (!Array.isArray(entry)) continue;
    const [begin, end] = entry as unknown[];
    if (!Number.isInteger(begin) || !Number.isInteger(end)) continue;
    const [b, e] = [begin as number, end as number];
    if (b < previousEnd || e <= b || e >= legLength) continue;
    previousEnd = e;
    out.push({ beginShapeIndex: b + offset, endShapeIndex: e + offset });
  }
  return out;
}

/** Up to two street names of the longest maneuvers, in route order. */
function summarize(maneuvers: Maneuver[]): string {
  const byName = new Map<string, { length: number; first: number }>();
  maneuvers.forEach((m, i) => {
    const name = m.streetNames[0];
    if (!name) return;
    const entry = byName.get(name);
    if (entry) entry.length += m.lengthMeters;
    else byName.set(name, { length: m.lengthMeters, first: i });
  });
  return [...byName.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 2)
    .sort((a, b) => a[1].first - b[1].first)
    .map(([name]) => name)
    .join(', ');
}

function parseTrip(trip: unknown, id: string): Route {
  if (!isObject(trip) || !Array.isArray(trip.legs) || trip.legs.length === 0) {
    throw new TypeError(INVALID);
  }
  if (!isObject(trip.summary)) throw new TypeError(INVALID);
  const factor = unitFactor(trip.units);
  const shape: LatLng[] = [];
  const maneuvers: Maneuver[] = [];
  const speedLimits: SpeedLimitSpan[] = [];
  const serviceRoads: ServiceRoadSpan[] = [];
  let classesKnown = true;
  const legs: RouteLeg[] = [];

  for (const leg of trip.legs) {
    if (!isObject(leg) || typeof leg.shape !== 'string' || !Array.isArray(leg.maneuvers)) {
      throw new TypeError(INVALID);
    }
    let legShape: LatLng[];
    try {
      legShape = decodePolyline(leg.shape, 6);
    } catch {
      throw new TypeError(INVALID);
    }
    // Legs share their boundary point; drop the duplicate when concatenating.
    const offset = shape.length === 0 ? 0 : shape.length - 1;
    // A loop, not push(...legShape): a long route has more points than a call can take arguments.
    for (let i = shape.length === 0 ? 0 : 1; i < legShape.length; i++) shape.push(legShape[i]!);
    for (const span of parseSpeedLimits(leg.speed_limits, offset, legShape.length)) {
      const prev = speedLimits[speedLimits.length - 1];
      if (!prev || span.beginShapeIndex >= prev.endShapeIndex) speedLimits.push(span);
    }
    const service = parseServiceRoads(leg.service_roads, offset, legShape.length);
    if (service) serviceRoads.push(...service);
    else classesKnown = false;
    let legLength = 0;
    let legTime = 0;
    for (const m of leg.maneuvers) {
      if (!isObject(m)) throw new TypeError(INVALID);
      const maneuver: Maneuver = {
        type: mapValhallaManeuverType(num(m.type)),
        instruction: typeof m.instruction === 'string' ? m.instruction : '',
        streetNames: Array.isArray(m.street_names)
          ? m.street_names.filter((s): s is string => typeof s === 'string')
          : [],
        beginShapeIndex: num(m.begin_shape_index) + offset,
        endShapeIndex: num(m.end_shape_index) + offset,
        lengthMeters: num(m.length) * factor,
        timeSeconds: num(m.time),
      };
      const pre = optString(m.verbal_pre_transition_instruction);
      const post = optString(m.verbal_post_transition_instruction);
      if (pre) maneuver.verbalPre = pre;
      if (post) maneuver.verbalPost = post;
      if (maneuver.endShapeIndex >= offset + legShape.length || maneuver.beginShapeIndex < offset) {
        throw new TypeError(INVALID);
      }
      maneuvers.push(maneuver);
      legLength += maneuver.lengthMeters;
      legTime += maneuver.timeSeconds;
    }
    // The leg's own summary when it has one; otherwise its maneuvers add up to it.
    const summary = isObject(leg.summary) ? leg.summary : {};
    const length = summary.length;
    const time = summary.time;
    legs.push({
      endShapeIndex: shape.length - 1,
      distanceMeters:
        typeof length === 'number' && Number.isFinite(length) ? length * factor : legLength,
      durationSeconds: typeof time === 'number' && Number.isFinite(time) ? time : legTime,
    });
  }
  if (shape.length === 0) throw new TypeError(INVALID);

  const route: Route = {
    id,
    shape,
    distanceMeters: num(trip.summary.length) * factor,
    durationSeconds: num(trip.summary.time),
    maneuvers,
    summary: summarize(maneuvers),
  };
  if (speedLimits.length > 0) route.speedLimits = speedLimits;
  if (classesKnown) route.serviceRoads = serviceRoads;
  if (legs.length > 1) route.legs = legs;
  return route;
}

/**
 * Parses a Valhalla `/route` response (`trip` plus optional `alternates: [{ trip }]`) into routes,
 * main route first. Accepts the parsed object or the raw JSON text.
 *
 * Throws `ValhallaError` for a Valhalla error body and `TypeError('Invalid Valhalla response')`
 * for anything malformed.
 */
export function parseValhallaResponse(json: unknown): Route[] {
  let data = json;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data) as unknown;
    } catch {
      throw new TypeError(INVALID);
    }
  }
  if (!isObject(data)) throw new TypeError(INVALID);
  if (typeof data.error_code === 'number') {
    throw new ValhallaError(
      data.error_code,
      typeof data.error === 'string' ? data.error : 'Routing error',
    );
  }
  const base = typeof data.id === 'string' && data.id.length > 0 ? data.id : 'route';
  const routes = [parseTrip(data.trip, `${base}-0`)];
  if (Array.isArray(data.alternates)) {
    data.alternates.forEach((alt, i) => {
      if (!isObject(alt)) throw new TypeError(INVALID);
      routes.push(parseTrip(alt.trip, `${base}-${i + 1}`));
    });
  }
  return routes;
}
