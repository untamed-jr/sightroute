import type { CarPlayMapMove } from './uiStore';

/** The part of a map view a pan needs: its center and what it shows, north up. */
export interface MapViewport {
  /** [lon, lat] */
  center: [number, number];
  /** [west, south, east, north] */
  bounds: [number, number, number, number];
}

/** A pan button moves the map by this share of what is on screen. */
export const PAN_STEP_FRACTION = 0.3;

const MAX_LAT = 85;

/**
 * Where the map's center goes for a pan asked for from the car, with north up.
 *
 * - `step`: a pan button. `dx` 1 looks further east, `dy` 1 further south (screen directions).
 * - `drag`: a finger drag of `dx`, `dy` points on a map `size` points large. The map follows
 *   the finger, so its center moves the other way.
 */
export function pannedCenter(
  viewport: MapViewport,
  move: Pick<CarPlayMapMove, 'kind' | 'dx' | 'dy'>,
  size: { width: number; height: number },
): [number, number] {
  const [west, south, east, north] = viewport.bounds;
  const lonSpan = Math.abs(east - west);
  const latSpan = Math.abs(north - south);
  let [lon, lat] = viewport.center;
  if (move.kind === 'step') {
    lon += move.dx * lonSpan * PAN_STEP_FRACTION;
    lat -= move.dy * latSpan * PAN_STEP_FRACTION;
  } else if (size.width > 0 && size.height > 0) {
    lon -= (move.dx / size.width) * lonSpan;
    lat += (move.dy / size.height) * latSpan;
  }
  // Keep the longitude on the map and the latitude off the poles.
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  lat = Math.min(MAX_LAT, Math.max(-MAX_LAT, lat));
  return [lon, lat];
}
