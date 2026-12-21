import { haversineMeters, type Camera, type CameraIndex, type LatLng } from '@sightroute/core';

/** How far from the driver the camera-detail shot looks for a camera. */
const SEARCH_RADIUS_METERS = 2000;

/**
 * The camera the camera-detail screenshot opens: the nearest plate reader that has a known
 * direction (so the sheet shows one) and names no operator or brand (the store screenshots name
 * no company or agency). Picked from the data at run time, because the snapshot changes.
 */
export function screenshotCamera(index: CameraIndex, near: LatLng): Camera | undefined {
  let best: { camera: Camera; meters: number } | undefined;
  for (const camera of index.near(near, SEARCH_RADIUS_METERS)) {
    if (camera.type !== 'alpr') continue;
    if (!camera.directions || camera.directions.length === 0) continue;
    if (camera.operator || camera.brand) continue;
    const meters = haversineMeters(near, camera);
    if (!best || meters < best.meters) best = { camera, meters };
  }
  return best?.camera;
}
