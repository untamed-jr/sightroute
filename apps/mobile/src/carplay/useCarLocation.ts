import type { LatLng } from '@sightroute/core';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

export interface CarLocation {
  position?: LatLng;
  /** Course over ground, degrees from north, when the car is moving. */
  heading?: number;
}

const WATCH_OPTIONS: Location.LocationOptions = {
  accuracy: Location.Accuracy.High,
  distanceInterval: 10,
  timeInterval: 2000,
};

/**
 * The car's position for the CarPlay map while no trip is running (a trip brings its own fixes).
 * Never asks for permission: a prompt belongs on the phone, not in a moving car. Without
 * permission the map simply doesn't follow. The position stays in memory.
 */
export function useCarLocation(enabled: boolean): CarLocation {
  const [location, setLocation] = useState<CarLocation>({});

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let subscription: Location.LocationSubscription | undefined;
    const update = (loc: Location.LocationObject) => {
      if (cancelled) return;
      const course = loc.coords.heading;
      setLocation({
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
  }, [enabled]);

  return location;
}
