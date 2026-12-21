import type { Fix } from '@sightroute/core';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useTrip } from '../state/trip';
import {
  initialAutoDrive,
  stepAutoDrive,
  type AutoDriveAction,
  type AutoDriveEvent,
  type AutoDriveState,
} from './autoDrive';

/** How often the map home tells the detector that time has passed with no new fix. */
const TICK_MS = 5_000;

/**
 * The detector's state, in memory only. It outlives the screens: a Drive ended by hand must keep
 * the map from starting another one until the phone has stopped.
 */
let current: AutoDriveState = initialAutoDrive();

export function dispatchAutoDrive(event: AutoDriveEvent): AutoDriveAction {
  const step = stepAutoDrive(current, event);
  current = step.state;
  return step.action;
}

export function autoDriveState(): Readonly<AutoDriveState> {
  return current;
}

/** Tests only. */
export function resetAutoDrive(): void {
  current = initialAutoDrive();
}

// Any trip, on the phone or in the car (both set these while running), is a trip to the detector.
useTrip.subscribe((state, previous) => {
  const running = state.navigating || state.driving;
  const was = previous.navigating || previous.driving;
  if (running && !was) dispatchAutoDrive({ type: 'tripStarted' });
  else if (!running && was) dispatchAutoDrive({ type: 'tripEnded' });
});

/**
 * The map home's half: feeds its positions to the detector and calls `onStart` once when the
 * phone has been moving at driving speed for a few seconds.
 *
 * `allowed` is false while starting isn't wanted: the setting is off, the map isn't the screen in
 * front, or a trip is running. Positions still count while paused, so the pause can end.
 */
export function useAutoDriveStarter(
  fix: Fix | undefined,
  options: { enabled: boolean; allowed: boolean; onStart: () => void },
): void {
  const { enabled } = options;
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!fix || !latest.current.enabled) return;
    const { phase } = current;
    if (phase === 'trip') return;
    if (
      phase === 'watching' &&
      !(latest.current.allowed && AppState.currentState !== 'background')
    ) {
      return;
    }
    if (dispatchAutoDrive({ type: 'fix', fix }) === 'start') latest.current.onStart();
  }, [fix]);

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => {
      // In a trip, time is the trip screen's to count (see useAutoDriveStopper).
      if (current.phase !== 'trip') dispatchAutoDrive({ type: 'tick', at: Date.now() });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [enabled]);
}

/**
 * The trip's half: feeds the trip's positions to the detector and calls `onStop` once a Drive
 * that started on its own has been stopped long enough (parked). Trips started by hand never stop
 * here.
 */
export function useAutoDriveStopper(fix: Fix | undefined, onStop: () => void): void {
  const latest = useRef(onStop);
  latest.current = onStop;
  useEffect(() => {
    if (!fix) return;
    if (dispatchAutoDrive({ type: 'fix', fix }) === 'stop') latest.current();
  }, [fix]);
  // Weak or missing fixes never reach `fix`: time passing still counts towards a stop.
  useEffect(() => {
    const timer = setInterval(() => {
      if (current.phase !== 'trip') return;
      if (dispatchAutoDrive({ type: 'tick', at: Date.now() }) === 'stop') latest.current();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, []);
}
