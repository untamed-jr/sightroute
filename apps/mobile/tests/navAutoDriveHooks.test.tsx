import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Fix } from '@sightroute/core';
import { act, renderHook } from '@testing-library/react-native';

import {
  autoDriveState,
  dispatchAutoDrive,
  resetAutoDrive,
  useAutoDriveStopper,
} from '../src/nav/useAutoDrive';
import { useTrip } from '../src/state/trip';

function fix(at: number, speed: number): Fix {
  return { lat: 37.77, lon: -122.42, accuracy: 5, speed, timestamp: at };
}

/** The map home has seen a few seconds at driving speed: Drive starts on its own. */
function startOnItsOwn() {
  const actions = [0, 2_000, 4_000, 6_000].map((at) =>
    dispatchAutoDrive({ type: 'fix', fix: fix(at, 15) }),
  );
  expect(actions.at(-1)).toBe('start');
}

describe('automatic driving alerts in the app', () => {
  beforeEach(() => {
    useTrip.setState({ driving: false, navigating: false });
    resetAutoDrive();
  });

  it('the trip screen leaves an automatic Drive once parked, once', async () => {
    startOnItsOwn();
    await act(async () => useTrip.getState().setDriving(true));
    const onStop = jest.fn();
    const { rerender } = await renderHook(
      ({ f }: { f: Fix | undefined }) => useAutoDriveStopper(f, onStop),
      { initialProps: { f: fix(10_000, 13) } },
    );
    for (let at = 11_000; at <= 200_000; at += 1_000) {
      await rerender({ f: fix(at, 0) });
    }
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(autoDriveState().phase).toBe('watching');
  });

  it('a Drive started by hand is never left on its own', async () => {
    await act(async () => useTrip.getState().setDriving(true));
    const onStop = jest.fn();
    const { rerender } = await renderHook(
      ({ f }: { f: Fix | undefined }) => useAutoDriveStopper(f, onStop),
      { initialProps: { f: fix(0, 0) } },
    );
    for (let at = 1_000; at <= 400_000; at += 1_000) {
      await rerender({ f: fix(at, 0) });
    }
    expect(onStop).not.toHaveBeenCalled();
  });

  it('follows the trip store: a trip ended by hand pauses automatic starts', () => {
    useTrip.getState().setNavigating(true);
    expect(autoDriveState().phase).toBe('trip');
    useTrip.getState().setNavigating(false);
    expect(autoDriveState().phase).toBe('paused');
  });
});
