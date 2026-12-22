import { bearingDegrees, cumulativeDistances, type LatLng } from '@sightroute/core';

/** A route line measured in meters from its start, for moving along it. */
export interface RouteTrack {
  shape: readonly LatLng[];
  /** Distance from the start to each shape point. */
  cum: readonly number[];
  length: number;
}

/** The part of the line redrawn with the car, and the pieces of the part further on. */
export const CHUNK_METERS = 400;

const tracks = new WeakMap<readonly LatLng[], RouteTrack>();

/** The track of a route's shape, or null when there is no line to follow. */
export function trackOf(shape: LatLng[] | undefined): RouteTrack | null {
  if (!shape || shape.length < 2) return null;
  let track = tracks.get(shape);
  if (!track) {
    const cum = cumulativeDistances(shape);
    track = { shape, cum, length: cum[cum.length - 1]! };
    tracks.set(shape, track);
  }
  return track.length > 0 ? track : null;
}

/** Index of the segment that holds `along`: the last point at or before it, never the final one. */
function segmentAt(track: RouteTrack, along: number): number {
  let lo = 0;
  let hi = track.cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (track.cum[mid]! <= along) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The point `along` meters from the start, clamped to the line. */
export function pointAlong(track: RouteTrack, along: number): LatLng {
  const s = Math.min(track.length, Math.max(0, along));
  const i = segmentAt(track, s);
  const a = track.shape[i]!;
  const b = track.shape[i + 1]!;
  const segment = track.cum[i + 1]! - track.cum[i]!;
  const t = segment > 0 ? Math.min(1, (s - track.cum[i]!) / segment) : 0;
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/** How far behind and ahead of the car the line is looked at for its direction. */
const HEADING_BEHIND_METERS = 6;
const HEADING_AHEAD_METERS = 12;

/**
 * The line's direction at `along`, over a car length or two either side: it swings through a
 * corner as the car does instead of snapping at the vertex.
 */
export function headingAlong(track: RouteTrack, along: number): number {
  const from = Math.max(0, Math.min(along, track.length) - HEADING_BEHIND_METERS);
  const to = Math.min(track.length, Math.max(along, 0) + HEADING_AHEAD_METERS);
  return bearingDegrees(pointAlong(track, from), pointAlong(track, to));
}

/** The line from `from` to `to` meters as GeoJSON coordinates; empty when there is nothing left. */
export function sliceTrack(track: RouteTrack, from: number, to: number): [number, number][] {
  const start = Math.max(0, from);
  const end = Math.min(track.length, to);
  if (!(end - start > 0.1)) return [];
  const first = pointAlong(track, start);
  const last = pointAlong(track, end);
  const out: [number, number][] = [[first.lon, first.lat]];
  for (let i = segmentAt(track, start) + 1; i < track.cum.length && track.cum[i]! < end; i++) {
    if (track.cum[i]! > start) out.push([track.shape[i]!.lon, track.shape[i]!.lat]);
  }
  out.push([last.lon, last.lat]);
  return out;
}

/** The chunk of the line that holds `along`. */
export function chunkAt(along: number): number {
  return Math.floor(Math.max(0, along) / CHUNK_METERS);
}

/**
 * The line just ahead of the car: from `along` to the end of the next chunk. It overlaps the
 * chunks drawn from `chunkAt(along) + 1` on, so there is never a gap between the two, whichever
 * the map redraws first.
 */
export function nearLine(track: RouteTrack, along: number): [number, number][] {
  return sliceTrack(track, along, (chunkAt(along) + 2) * CHUNK_METERS);
}

/** The whole line cut into chunks, each with its index `i`, so passed ones can be filtered out. */
export function chunkFeatures(
  track: RouteTrack | null,
): GeoJSON.FeatureCollection<GeoJSON.LineString, { i: number }> {
  const features: GeoJSON.Feature<GeoJSON.LineString, { i: number }>[] = [];
  if (track) {
    for (let i = 0; i * CHUNK_METERS < track.length; i++) {
      const coordinates = sliceTrack(track, i * CHUNK_METERS, (i + 1) * CHUNK_METERS);
      if (coordinates.length < 2) continue;
      features.push({
        type: 'Feature',
        properties: { i },
        geometry: { type: 'LineString', coordinates },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}
