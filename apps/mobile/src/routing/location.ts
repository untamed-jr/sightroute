import type { LatLng } from '@sightroute/core';
import * as Location from 'expo-location';

import { requestLocationPermission } from '../nav/locationRequest';

/** How old a last-known fix may be to plan from it. */
const ORIGIN_MAX_AGE_MS = 2 * 60_000;
/** A last-known fix less accurate than this is replaced by a fresh one. */
const ORIGIN_MAX_ACCURACY_M = 200;
/** Give up on a fresh fix after this long. */
const FRESH_FIX_TIMEOUT_MS = 10_000;

function toLatLng(loc: Location.LocationObject): LatLng {
  return { lat: loc.coords.latitude, lon: loc.coords.longitude };
}

async function hasForegroundPermission(): Promise<boolean> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return status === Location.PermissionStatus.GRANTED;
  } catch {
    return false;
  }
}

/**
 * The phone's last known position, for search bias only. Never asks for permission: if
 * location is off, search simply isn't biased.
 */
export async function getSearchBias(): Promise<LatLng | undefined> {
  if (!(await hasForegroundPermission())) return undefined;
  try {
    const last = await Location.getLastKnownPositionAsync();
    return last ? toLatLng(last) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Where a route starts: a recent last-known fix, or a fresh one. Returns null when location
 * permission isn't granted, location services are off, or no fix arrives in time. Foreground
 * ("When In Use") only, and never prompts.
 */
export async function getRouteOrigin(): Promise<LatLng | null> {
  if (!(await hasForegroundPermission())) return null;
  try {
    const last = await Location.getLastKnownPositionAsync({
      maxAge: ORIGIN_MAX_AGE_MS,
      requiredAccuracy: ORIGIN_MAX_ACCURACY_M,
    });
    if (last) return toLatLng(last);
  } catch {
    // Fall through to a fresh fix.
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), FRESH_FIX_TIMEOUT_MS);
    });
    const fresh = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      timeout,
    ]);
    return fresh ? toLatLng(fresh) : null;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Asks for "When In Use" location, or opens the app's system settings when the user has
 * already said no and the system won't ask again. Resolves to whether it's now granted.
 */
export async function requestForegroundLocation(
  openSettings: () => Promise<void>,
): Promise<boolean> {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.status === Location.PermissionStatus.GRANTED) return true;
    if (!current.canAskAgain) {
      await openSettings();
      return false;
    }
    const next = await requestLocationPermission();
    return next?.status === Location.PermissionStatus.GRANTED;
  } catch {
    return false;
  }
}
