import {
  destinationPoint,
  normalizeDegrees,
  type BBox,
  type Camera,
  type CameraIndex,
  type CameraType,
  type LatLng,
} from '@sightroute/core';
import type { Feature, FeatureCollection, Point, Polygon } from 'geojson';

import { mapStrings } from '../i18n/map';

/** "Nearby" means within about a mile. */
export const NEARBY_RADIUS_METERS = 1609;

/** Below this zoom the map shows a precomputed grid of counts instead of individual cameras. */
export const AGGREGATE_BELOW_ZOOM = 9;
/** More cameras than this in the fed area are shown as a grid too, so the map stays smooth. */
export const MAX_POINT_FEATURES = 6000;
/** Direction wedges appear from this zoom. */
export const WEDGE_MIN_ZOOM = 15;
/** Approximate width of an aggregate cell, in screen points. */
const CELL_POINTS = 64;

/**
 * The camera-density heat map (Map layers). Fully shown below `start`, fading out to `end` while
 * the pins fade in, and not drawn or fed from `HEAT_MAX_ZOOM`.
 */
export const HEAT_FADE = { start: 9, end: 11 } as const;
export const HEAT_MAX_ZOOM = 11;
/** Heat points sent to the map at most; the grid coarsens until it fits. */
export const MAX_HEAT_FEATURES = 5000;
/** Heat cells are finer than the count grid, so the shading follows roads and towns. */
const HEAT_CELL_POINTS = 12;
const WORLD: BBox = { minLat: -90, minLon: -180, maxLat: 90, maxLon: 180 };
const WEDGE_RADIUS_METERS = 40;
const WEDGE_HALF_ANGLE = 30;

/**
 * Properties on every feature of the camera source. `n` is the number of cameras the feature
 * stands for, and `a`/`s`/`r` how many of them are ALPR, speed and red-light, so clusters
 * (native or precomputed) can be sized, labelled and colored by their main type.
 */
export interface CameraFeatureProps {
  /** Camera id (single cameras only). */
  id?: string;
  type: CameraType;
  n: number;
  a: number;
  s: number;
  r: number;
}

export type CameraPointFeature = Feature<Point, CameraFeatureProps>;
export type CameraWedgeFeature = Feature<Polygon, { type: CameraType }>;

/** What the map home feeds the camera layer for the current view. */
export interface ViewportSelection {
  /** Cameras to show, clustered by the map. Empty when `aggregates` is set. */
  cameras: Camera[];
  /** Precomputed grid counts, shown instead of cameras when zoomed out or very dense. */
  aggregates?: CameraPointFeature[];
  /** The area the selection covers; select again when the view leaves it. */
  covers: BBox;
  /** Zoom the selection was made for. */
  zoom: number;
}

/** What the heat map is fed for a view (see `selectHeat`). */
export interface HeatSelection {
  /** Weighted points; always set, so a new zoom band selects again. */
  aggregates: HeatPointFeature[];
  covers: BBox;
  zoom: number;
}

/** `[west, south, east, north]` (MapLibre's LngLatBounds) as a core BBox. */
export function bboxFromBounds(bounds: readonly [number, number, number, number]): BBox {
  const [west, south, east, north] = bounds;
  return { minLat: south, minLon: west, maxLat: north, maxLon: east };
}

/** The box grown by `fraction` of its size on every side, clamped to valid latitudes. */
export function padBBox(bbox: BBox, fraction: number): BBox {
  const dLat = (bbox.maxLat - bbox.minLat) * fraction;
  const dLon = (bbox.maxLon - bbox.minLon) * fraction;
  return {
    minLat: Math.max(-90, bbox.minLat - dLat),
    maxLat: Math.min(90, bbox.maxLat + dLat),
    minLon: Math.max(-180, bbox.minLon - dLon),
    maxLon: Math.min(180, bbox.maxLon + dLon),
  };
}

export function containsBBox(outer: BBox, inner: BBox): boolean {
  return (
    inner.minLat >= outer.minLat &&
    inner.maxLat <= outer.maxLat &&
    inner.minLon >= outer.minLon &&
    inner.maxLon <= outer.maxLon
  );
}

/**
 * Whether a selection must be made again for a view of `view` at `zoom`: the view left the
 * area it covers, or the zoom moved to another band.
 */
export function needsRefeed(
  built: (Pick<ViewportSelection, 'covers' | 'zoom'> & { aggregates?: readonly unknown[] }) | null,
  view: BBox,
  zoom: number,
): boolean {
  if (!built) return true;
  if (!containsBBox(built.covers, view)) return true;
  if (built.aggregates) return Math.floor(zoom) !== Math.floor(built.zoom);
  // Points are zoom-independent above the aggregate threshold.
  return zoom < AGGREGATE_BELOW_ZOOM;
}

function counts(type: CameraType): Pick<CameraFeatureProps, 'a' | 's' | 'r'> {
  return {
    a: type === 'alpr' ? 1 : 0,
    s: type === 'speed' ? 1 : 0,
    r: type === 'red_light' ? 1 : 0,
  };
}

function pointFeature(cam: Camera): CameraPointFeature {
  return {
    type: 'Feature',
    id: cam.id,
    geometry: { type: 'Point', coordinates: [cam.lon, cam.lat] },
    properties: { id: cam.id, type: cam.type, n: 1, ...counts(cam.type) },
  };
}

/** A sector polygon showing the way a camera faces. */
function wedgeFeature(cam: Camera, direction: number): CameraWedgeFeature {
  const ring: [number, number][] = [[cam.lon, cam.lat]];
  for (let step = -WEDGE_HALF_ANGLE; step <= WEDGE_HALF_ANGLE; step += 10) {
    const p = destinationPoint(cam, normalizeDegrees(direction + step), WEDGE_RADIUS_METERS);
    ring.push([p.lon, p.lat]);
  }
  ring.push([cam.lon, cam.lat]);
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: { type: cam.type },
  };
}

function mainType(a: number, s: number, r: number): CameraType {
  if (a >= s && a >= r) return 'alpr';
  return s >= r ? 'speed' : 'red_light';
}

/** Grid cell size in degrees of longitude for a zoom (MapLibre's 512 px tiles). */
export function cellDegrees(zoom: number, cellPoints = CELL_POINTS): number {
  return (360 * cellPoints) / (512 * 2 ** Math.floor(zoom));
}

/**
 * Groups cameras into a lat/lon grid: one feature per occupied cell, at the mean position of its
 * cameras. A cell with one camera stays that camera.
 */
export function aggregateCameras(
  cameras: readonly Camera[],
  zoom: number,
  cell = cellDegrees(zoom),
): CameraPointFeature[] {
  const cells = new Map<
    string,
    { lat: number; lon: number; a: number; s: number; r: number; first: Camera }
  >();
  for (const cam of cameras) {
    const key = `${Math.floor(cam.lat / cell)}:${Math.floor(cam.lon / cell)}`;
    const c = counts(cam.type);
    const acc = cells.get(key);
    if (acc) {
      acc.lat += cam.lat;
      acc.lon += cam.lon;
      acc.a += c.a;
      acc.s += c.s;
      acc.r += c.r;
    } else {
      cells.set(key, { lat: cam.lat, lon: cam.lon, ...c, first: cam });
    }
  }
  const features: CameraPointFeature[] = [];
  for (const acc of cells.values()) {
    const n = acc.a + acc.s + acc.r;
    if (n === 1) {
      features.push(pointFeature(acc.first));
      continue;
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [acc.lon / n, acc.lat / n] },
      properties: { type: mainType(acc.a, acc.s, acc.r), n, a: acc.a, s: acc.s, r: acc.r },
    });
  }
  return features;
}

/** Point features for cameras of `types`, keyed by camera id. */
export function cameraPointFeatures(
  cameras: readonly Camera[],
  types: readonly CameraType[],
): FeatureCollection<Point, CameraFeatureProps> {
  const wanted = new Set(types);
  return {
    type: 'FeatureCollection',
    features: cameras.filter((c) => wanted.has(c.type)).map(pointFeature),
  };
}

/** One wedge per facing direction of each camera of `types`. */
export function cameraWedgeFeatures(
  cameras: readonly Camera[],
  types: readonly CameraType[],
): FeatureCollection<Polygon, { type: CameraType }> {
  const wanted = new Set(types);
  const features: CameraWedgeFeature[] = [];
  for (const cam of cameras) {
    if (!wanted.has(cam.type)) continue;
    for (const dir of cam.directions ?? []) {
      if (Number.isFinite(dir)) features.push(wedgeFeature(cam, dir));
    }
  }
  return { type: 'FeatureCollection', features };
}

/**
 * What the map home shows for a view: the cameras of `types` in the view plus a margin, or,
 * zoomed out or in very dense areas, a grid of counts. Only this slice of the ~150k cameras
 * ever reaches the map, which then clusters it.
 */
export function selectViewport(
  index: CameraIndex,
  view: BBox,
  zoom: number,
  types: readonly CameraType[],
): ViewportSelection {
  const covers = padBBox(view, zoom < AGGREGATE_BELOW_ZOOM ? 1 : 0.5);
  const wanted = new Set(types);
  const cameras = index.within(covers).filter((c) => wanted.has(c.type));
  if (zoom < AGGREGATE_BELOW_ZOOM || cameras.length > MAX_POINT_FEATURES) {
    return { cameras: [], aggregates: aggregateCameras(cameras, zoom), covers, zoom };
  }
  return { cameras, covers, zoom };
}

/**
 * What the map home feeds the pins: `selectViewport`, except that with the heat map on and the
 * map zoomed out past where the pins start to fade in, nothing at all (the heat map stands in for
 * them), so a national view doesn't scan every camera twice.
 */
export function selectPins(
  index: CameraIndex,
  view: BBox,
  zoom: number,
  types: readonly CameraType[],
  heatmap: boolean,
): ViewportSelection {
  if (heatmap && zoom < HEAT_FADE.start)
    return { cameras: [], aggregates: [], covers: WORLD, zoom };
  return selectViewport(index, view, zoom, types);
}

/**
 * What the camera-density heat map draws for a view: the cameras of `types` in the view plus a
 * margin, summed into a fine grid. Each point carries its count in `n`, which the layer uses as
 * its weight, so about 5,000 points stand for all ~150k cameras at a national zoom. The grid
 * coarsens if the fed area would still need more. From `HEAT_MAX_ZOOM`, where the heat map has
 * faded out, it feeds nothing.
 */
export function selectHeat(
  index: CameraIndex,
  view: BBox,
  zoom: number,
  types: readonly CameraType[],
): HeatSelection {
  if (zoom >= HEAT_MAX_ZOOM || types.length === 0) {
    return { aggregates: [], covers: WORLD, zoom };
  }
  const covers = padBBox(view, 1);
  const wanted = new Set(types);
  const cameras = index.within(covers).filter((c) => wanted.has(c.type));
  let cell = cellDegrees(zoom, HEAT_CELL_POINTS);
  let points = heatPoints(cameras, cell);
  while (points.length > MAX_HEAT_FEATURES) {
    cell *= 2;
    points = heatPoints(cameras, cell);
  }
  return { aggregates: points, covers, zoom };
}

/** A heat point: where a grid cell's cameras are, and how many (`n`). Nothing else is sent. */
export type HeatPointFeature = Feature<Point, { n: number }>;

/** 1e-4°, about 10 m: plenty for a heat map, and a smaller payload for the map. */
const round4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Sums cameras into a grid of `cell` degrees: one point per occupied cell, at their mean. */
function heatPoints(cameras: readonly Camera[], cell: number): HeatPointFeature[] {
  const cells = new Map<number, { lat: number; lon: number; n: number }>();
  // Cell rows and columns as one number key: 1e6 columns is far more than a world at any zoom.
  for (const cam of cameras) {
    const key = Math.floor(cam.lat / cell) * 1e6 + Math.floor(cam.lon / cell);
    const acc = cells.get(key);
    if (acc) {
      acc.lat += cam.lat;
      acc.lon += cam.lon;
      acc.n += 1;
    } else {
      cells.set(key, { lat: cam.lat, lon: cam.lon, n: 1 });
    }
  }
  const out: HeatPointFeature[] = [];
  for (const { lat, lon, n } of cells.values()) {
    out.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [round4(lon / n), round4(lat / n)] },
      properties: { n },
    });
  }
  return out;
}

/** Number of cameras of `types` within about a mile of `position`. */
export function countNearby(
  index: CameraIndex,
  position: LatLng,
  types: readonly CameraType[],
  radiusMeters = NEARBY_RADIUS_METERS,
): number {
  const wanted = new Set(types);
  let n = 0;
  for (const cam of index.near(position, radiusMeters)) if (wanted.has(cam.type)) n++;
  return n;
}

/** An eight-point compass word ("north", "southeast", …) for a bearing in degrees. */
export function compassWord(degrees: number): string {
  const i = Math.round(normalizeDegrees(degrees) / 45) % 8;
  return mapStrings.compass[i] ?? mapStrings.compass[0];
}

/** "north", or "north and southwest" for a camera facing several ways; undefined when unknown. */
export function facingText(directions: readonly number[] | undefined): string | undefined {
  const words: string[] = [];
  for (const d of directions ?? []) {
    if (!Number.isFinite(d)) continue;
    const w = compassWord(d);
    if (!words.includes(w)) words.push(w);
  }
  return words.length > 0 ? mapStrings.facingList(words) : undefined;
}

/** Where to fix or add a camera in OpenStreetMap: its node in the editor, or the editor. */
export function osmEditUrl(cameraId: string): string {
  const match = /^osm-n(\d+)$/.exec(cameraId);
  return match
    ? `https://www.openstreetmap.org/edit?node=${match[1]}`
    : 'https://www.openstreetmap.org/edit';
}
