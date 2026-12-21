import type { Fix, LatLng } from '@sightroute/core';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';

export type LocationPermission = 'unknown' | 'granted' | 'denied';

export interface UserLocation {
  permission: LocationPermission;
  /** The latest position while permission is granted. */
  position?: LatLng;
  /** The same position with its speed, accuracy and time, for automatic driving alerts. */
  fix?: Fix;
  /**
   * Asks for "While Using" location access, or opens the app's system settings when the
   * system won't ask again.
   */
  request: () => Promise<void>;
}

/** Updates often enough for the nearby count, rarely enough to be easy on the battery. */
const WATCH_OPTIONS: Location.LocationOptions = {
  accuracy: Location.Accuracy.Balanced,
  distanceInterval: 25,
  timeInterval: 5000,
};

/**
 * With automatic driving alerts on: GPS accuracy, so the phone reports its speed. Still only a
 * fix every 25 m, and only while the app is open.
 */
const SPEED_WATCH_OPTIONS: Location.LocationOptions = {
  ...WATCH_OPTIONS,
  accuracy: Location.Accuracy.High,
};

function toFix(loc: Location.LocationObject): Fix {
  const { latitude, longitude, accuracy, heading, speed } = loc.coords;
  return {
    lat: latitude,
    lon: longitude,
    accuracy: accuracy ?? Number.POSITIVE_INFINITY,
    ...(heading !== null && heading !== undefined ? { heading } : {}),
    ...(speed !== null && speed !== undefined ? { speed } : {}),
    timestamp: loc.timestamp,
  };
}

/**
 * The user's position for the map home, using foreground ("While Using") permission only.
 * Never asks for "Always". Position stays in memory and is never sent anywhere.
 */
export function useUserLocation(options: { speed?: boolean } = {}): UserLocation {
  const wantSpeed = options.speed ?? false;
  const [permission, setPermission] = useState<LocationPermission>('unknown');
  const [position, setPosition] = useState<LatLng>();
  const [fix, setFix] = useState<Fix>();
  const canAskAgain = useRef(true);

  const apply = useCallback((res: Location.LocationPermissionResponse) => {
    canAskAgain.current = res.canAskAgain;
    setPermission(res.granted ? 'granted' : res.status === 'undetermined' ? 'unknown' : 'denied');
    return res.granted;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let res = await Location.getForegroundPermissionsAsync();
        if (!res.granted && res.status === 'undetermined') {
          res = await Location.requestForegroundPermissionsAsync();
        }
        if (cancelled) return;
        if (!apply(res)) setPermission('denied');
      } catch {
        if (!cancelled) setPermission('denied');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  useEffect(() => {
    if (permission !== 'granted') return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | undefined;
    const update = (loc: Location.LocationObject, live = true) => {
      if (cancelled) return;
      // A position (not its speed) only changes when it moves, so the nearby count isn't redone.
      setPosition((prev) =>
        prev && prev.lat === loc.coords.latitude && prev.lon === loc.coords.longitude
          ? prev
          : { lat: loc.coords.latitude, lon: loc.coords.longitude },
      );
      // The last known position can be old: it says nothing about speed now.
      if (live) setFix(toFix(loc));
    };
    Location.getLastKnownPositionAsync()
      .then((loc) => {
        if (loc) update(loc, false);
      })
      .catch(() => undefined);
    Location.watchPositionAsync(wantSpeed ? SPEED_WATCH_OPTIONS : WATCH_OPTIONS, (loc) =>
      update(loc),
    )
      .then((sub) => {
        if (cancelled) sub.remove();
        else subscription = sub;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [permission, wantSpeed]);

  const request = useCallback(async () => {
    if (!canAskAgain.current) {
      await Linking.openSettings().catch(() => undefined);
      return;
    }
    try {
      apply(await Location.requestForegroundPermissionsAsync());
    } catch {
      setPermission('denied');
    }
  }, [apply]);

  return { permission, position, fix, request };
}
