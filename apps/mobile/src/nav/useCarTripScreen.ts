import { router } from 'expo-router';
import { useEffect } from 'react';

import { useTripHub } from './tripHub';

/**
 * Opens the trip screen on the phone when a trip is started in the car (or is already running
 * there when the phone UI opens), so the trip shows on both displays. Used by the home screen,
 * which is always at the bottom of the phone's stack.
 */
export function useCarTripScreen(): void {
  const carTripId = useTripHub((s) => s.carTrip?.id);
  useEffect(() => {
    if (carTripId === undefined) return;
    router.push({ pathname: '/navigate', params: { mode: 'carplay' } });
  }, [carTripId]);
}
