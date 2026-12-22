import type { Fix, LatLng } from '@sightroute/core';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

import { isUsableFix, toFix } from '../nav/fix';
import type { LocationAccess } from '../nav/locationRequest';

export interface CarLocation {
  position?: LatLng;
  /** The same position with its time and speed, for moving the marker between fixes. */
  fix?: Fix;
  /** Course over ground, degrees from north, when the car is moving. */
  heading?: number;
}

const WATCH_OPTIONS: Location.LocationOptions = {
  // Every fix, so the marker moves live here too. Not the trip's accuracy: wireless CarPlay runs
  // on the phone's battery.
  accuracy: Location.Accuracy.High,
  distanceInterval: 0,
  timeInterval: 1000,
};

/**
 * The car's position for the CarPlay map while no trip is running (a trip brings its own fixes).
 * It asks for nothing itself: the controller reads (and on a first run asks for) location access,
 * and `access` says how that stands, so the position starts as soon as access is granted.
 * Without it the map simply doesn't follow. The position stays in memory.
 */
export function useCarLocation(enabled: boolean, access: LocationAccess | null): CarLocation {
  const [location, setLocation] = useState<CarLocation>({});

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let subscription: Location.LocationSubscription | undefined;
    const update = (loc: Location.LocationObject) => {
      if (cancelled) return;
      const course = loc.coords.heading;
      const fix = toFix(loc);
      setLocation({
        // An inaccurate position still says which area to show; it only isn't one to move from.
        fix: isUsableFix(fix) ? fix : { ...fix, speed: undefined, heading: undefined },
        position: { lat: loc.coords.latitude, lon: loc.coords.longitude },
        heading: typeof course === 'number' && course >= 0 ? course : undefined,
      });
    };
    (async () => {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted || cancelled) return;
        const last = await Location.getLastKnownPositionAsync();
        if (last) update(last);
        const sub = await Location.watchPositionAsync(WATCH_OPTIONS, update);
        if (cancelled) sub.remove();
        else subscription = sub;
      } catch {
        // No location on this device right now: the map stays where it is.
      }
    })();
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [enabled, access]);

  return location;
}
