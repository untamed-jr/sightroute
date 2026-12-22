import * as Location from 'expo-location';

export type LocationAccess = 'granted' | 'denied' | 'undetermined';

/** "While Using" location access as it stands. Never asks. */
export async function getLocationAccess(): Promise<LocationAccess> {
  try {
    const res = await Location.getForegroundPermissionsAsync();
    if (res.granted) return 'granted';
    return res.status === 'undetermined' ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

type Answer = Location.LocationPermissionResponse | null;

const waiting = new Set<(answer: Answer) => void>();

/**
 * Asks for "While Using" location with the system prompt, which iOS shows on the phone. Resolves
 * to iOS's answer, or null when asking failed; never rejects.
 *
 * For requests that can overlap: setup on the phone, the map, a trip starting, and CarPlay. expo-location
 * on iOS answers only the latest of two overlapping requests, so here the answer to one is the
 * answer to all of them. Every call still makes its own request: an earlier one may have had no
 * screen to show the prompt on, and then it is never answered. For the same reason, don't hold
 * anything up waiting for the result where the driver can't see the phone.
 */
export function requestLocationPermission(): Promise<Answer> {
  return new Promise((resolve) => {
    waiting.add(resolve);
    const settle = (result: Answer) => {
      const all = [...waiting];
      waiting.clear();
      for (const answer of all) answer(result);
    };
    Location.requestForegroundPermissionsAsync().then(
      (res) => settle(res),
      () => settle(null),
    );
  });
}

/** `requestLocationPermission`, as whether location was granted. */
export async function requestLocationAccess(): Promise<boolean> {
  return (await requestLocationPermission())?.granted ?? false;
}
