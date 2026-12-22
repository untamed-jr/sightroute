/** A WGS84 coordinate. */
export type LatLng = { lat: number; lon: number };

/** Camera categories Sightroute knows about. */
export type CameraType = 'alpr' | 'speed' | 'red_light';

export const CAMERA_TYPES: readonly CameraType[] = ['alpr', 'speed', 'red_light'];

export interface Camera {
  /** Stable id, e.g. `osm-n123456`. */
  id: string;
  lat: number;
  lon: number;
  type: CameraType;
  /** Directions the camera faces, degrees clockwise from north (0..360). Absent when unknown. */
  directions?: number[];
  operator?: string;
  brand?: string;
}

export type Units = 'imperial' | 'metric';

export type ManeuverType =
  | 'depart'
  | 'arrive'
  | 'straight'
  | 'slight_left'
  | 'left'
  | 'sharp_left'
  | 'slight_right'
  | 'right'
  | 'sharp_right'
  | 'uturn'
  | 'merge'
  | 'ramp'
  | 'exit'
  | 'roundabout'
  | 'fork'
  | 'other';

export interface Maneuver {
  type: ManeuverType;
  instruction: string;
  verbalPre?: string;
  verbalPost?: string;
  streetNames: string[];
  beginShapeIndex: number;
  endShapeIndex: number;
  lengthMeters: number;
  timeSeconds: number;
}

/** Unit a speed limit was posted in. */
export type SpeedUnit = 'mph' | 'kmh';

/**
 * The posted speed limit along a stretch of a route: from shape point `beginShapeIndex` to
 * `endShapeIndex` (inclusive, indexes into `Route.shape`). `value` is the number on the sign, in
 * `unit`. A stretch with no span has no known limit.
 */
export interface SpeedLimitSpan {
  beginShapeIndex: number;
  endShapeIndex: number;
  value: number;
  unit: SpeedUnit;
}

/**
 * A stretch of a route on service roads (alleys, driveways, parking aisles): from shape point
 * `beginShapeIndex` to `endShapeIndex` (inclusive, indexes into `Route.shape`).
 */
export interface ServiceRoadSpan {
  beginShapeIndex: number;
  endShapeIndex: number;
}

/**
 * One leg of a route with stops: from the start (or the stop before) to the next stop (or the
 * destination). `endShapeIndex` indexes into `Route.shape`, where the leg's stop is.
 */
export interface RouteLeg {
  endShapeIndex: number;
  distanceMeters: number;
  durationSeconds: number;
}

/** The most stops a trip can have before its destination. */
export const MAX_TRIP_STOPS = 3;

export interface Route {
  id: string;
  shape: LatLng[];
  distanceMeters: number;
  durationSeconds: number;
  maneuvers: Maneuver[];
  summary: string;
  /**
   * Known speed limits along the route, in route order and not overlapping. Absent when the
   * route was planned without them or the provider knows none.
   */
  speedLimits?: SpeedLimitSpan[];
  /**
   * Where the route is on service roads, in route order and not overlapping; empty when it never
   * is. Absent when the provider gave no road classes (then nothing is known, not "none").
   */
  serviceRoads?: ServiceRoadSpan[];
  /**
   * The legs of a route with stops, in order; the last ends at the destination. Absent on a
   * route with a single leg (no stops).
   */
  legs?: RouteLeg[];
}

/** Road features a route can avoid, set in Settings → Route options. */
export type RoadAvoid = 'tolls' | 'highways' | 'ferries';

export const ROAD_AVOIDS: readonly RoadAvoid[] = ['tolls', 'highways', 'ferries'];

export interface RouteRequest {
  origin: LatLng;
  /**
   * Direction of travel at the origin, degrees from north, when the driver is moving (a reroute).
   * The route then starts the way the car is going instead of with a U-turn. Leave it out when
   * unknown; values outside [0, 360) are ignored.
   */
  originHeading?: number;
  destination: LatLng;
  /**
   * Places to pass through on the way, shaping the route without splitting it into legs. Not
   * used by the app; kept for the Valhalla contract.
   */
  via?: LatLng[];
  /**
   * Stops to make before the destination, in order (at most `MAX_TRIP_STOPS`). Each one ends a
   * leg of the route (`Route.legs`). Routes with stops come one per request: no alternates.
   */
  stops?: LatLng[];
  excludeLocations?: LatLng[];
  /**
   * Road features to avoid. Routers treat these as strong preferences: with no other road, the
   * route still uses them.
   */
  avoid?: RoadAvoid[];
  alternates?: number;
  units?: Units;
  /**
   * BCP 47 tag the router writes its turn instructions in. Defaults to `en-US`, which is what
   * every release before Spanish sent; the relay turns `es-US` into Geoapify's `lang=es`.
   */
  language?: string;
  /**
   * Ask for the speed limits along the route (`Route.speedLimits`). Through the relay and
   * Geoapify this costs one more credit per request, so it is opt-in.
   */
  speedLimits?: boolean;
  /**
   * Ask where the route is on service roads (`Route.serviceRoads`). `planRoutes` always sets it.
   * Through the relay it shares Geoapify's road details with `speedLimits`: asking for both costs
   * the same one more credit as either.
   */
  roadClasses?: boolean;
}

export interface RouteProvider {
  route(req: RouteRequest, signal?: AbortSignal): Promise<Route[]>;
}

/**
 * Categories the search screen offers as quick chips. The relay maps each to the provider's own
 * category keys (`workers/relay/src/geoapify.ts`).
 */
export type PlaceCategory = 'gas' | 'food' | 'coffee' | 'ev_charging' | 'parking' | 'groceries';

export const PLACE_CATEGORIES: readonly PlaceCategory[] = [
  'gas',
  'food',
  'coffee',
  'ev_charging',
  'parking',
  'groceries',
];

/** Where a business search result came from, for its credit (relay `/v1/business`). */
export type PlaceSource = 'overture';

export interface Place {
  id: string;
  name: string;
  label: string;
  lat: number;
  lon: number;
  category?: string;
  /** Set only on business search results: Overture Maps (self-hosted). */
  source?: PlaceSource;
  /** Street address on its own ("1 Main St, Springfield, IL 62701"), when the answer has one. */
  address?: string;
}
