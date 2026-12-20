import type { Camera, CameraIndex, CameraType, LatLng } from '@sightroute/core';
import { useMemo } from 'react';

/** Cameras drawn on the trip map: those within this distance of the driver. */
const MAP_CAMERA_RADIUS_METERS = 3000;
/** The camera list is rebuilt when the driver has moved about this far (0.005° ≈ 500 m). */
const MAP_CAMERA_GRID_DEGREES = 0.005;
const MAX_MAP_CAMERAS = 400;
/**
 * The cameras to draw on a trip map: those of the given types around the driver. The list is
 * rebuilt only when the driver has moved to another grid cell, not on every fix.
 */
export function useNearbyCameras(
  index: CameraIndex | null,
  position: LatLng | undefined,
  types: readonly CameraType[],
): Camera[] {
  const cellLat = position ? Math.round(position.lat / MAP_CAMERA_GRID_DEGREES) : null;
  const cellLon = position ? Math.round(position.lon / MAP_CAMERA_GRID_DEGREES) : null;
  const typesKey = types.join(',');
  return useMemo(() => {
    if (!index || cellLat === null || cellLon === null) return [];
    const center = {
      lat: cellLat * MAP_CAMERA_GRID_DEGREES,
      lon: cellLon * MAP_CAMERA_GRID_DEGREES,
    };
    return index
      .near(center, MAP_CAMERA_RADIUS_METERS)
      .filter((c) => typesKey.split(',').includes(c.type))
      .slice(0, MAX_MAP_CAMERAS);
  }, [index, cellLat, cellLon, typesKey]);
}
