import { describe, expect, it, jest } from '@jest/globals';
import { destinationPoint, type Fix } from '@sightroute/core';
import { openPack } from '@sightroute/speed-limits';
import { act, renderHook } from '@testing-library/react-native';

import { PackBuilder } from '../../../tools/speed-limits/src/encode';
import { roadClassCode } from '../../../tools/speed-limits/src/format';
import type { SpeedLimitAnswer, TracePoint } from '../src/api/relay';
import { useSpeedLimit } from '../src/speedLimits/useSpeedLimit';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

type Request = (trace: TracePoint[], signal: AbortSignal) => Promise<SpeedLimitAnswer>;

const START = { lat: 38.5, lon: -121.5 };

/** Northbound at 30 m/s, a fix a second, with real timestamps (the hook uses Date.now). */
function fixes(n: number): Fix[] {
  let at = START;
  const t0 = Date.now();
  return Array.from({ length: n }, (_, i) => {
    at = destinationPoint(at, 0, 30);
    return {
      lat: at.lat,
      lon: at.lon,
      accuracy: 5,
      heading: 0,
      speed: 30,
      timestamp: t0 + i * 1000,
    };
  });
}

/** A pack with the northbound road the fixes drive on, posted 65 mph. */
function roadPack() {
  const b = new PackBuilder();
  b.add({
    coords: [
      [START.lon, START.lat],
      [START.lon, START.lat + 0.05],
    ],
    classCode: roadClassCode('motorway'),
    forward: 65,
    backward: 65,
    oneway: false,
    unitAssumed: false,
  });
  return openPack(b.build().bytes);
}

const answer55: Request = async (trace) => ({
  limit: { value: 55, unit: 'mph' },
  roadClass: 'primary',
  shape: trace.map(({ lat, lon }) => ({ lat, lon })),
});

async function drive(
  request: Request,
  packsAt: (lat: number, lon: number) => ReturnType<typeof roadPack>[],
  n: number,
) {
  jest.useFakeTimers();
  const path = fixes(n);
  const { result, rerender } = await renderHook(
    ({ fix, wanted }: { fix?: Fix; wanted: boolean }) =>
      useSpeedLimit(fix, wanted, { request, packsAt }),
    { initialProps: { fix: undefined as Fix | undefined, wanted: true } },
  );
  for (const fix of path) {
    jest.setSystemTime(fix.timestamp);
    await rerender({ fix, wanted: true });
    await act(async () => {
      jest.runOnlyPendingTimers();
      await Promise.resolve();
    });
  }
  return { result, rerender, path };
}

describe('useSpeedLimit', () => {
  it('shows the pack limit and never asks the relay where a pack has the road', async () => {
    const request = jest.fn<Request>(answer55);
    const pack = roadPack();
    const { result } = await drive(request, () => [pack], 30);
    expect(result.current).toEqual({ value: 65, unit: 'mph', source: 'pack' });
    expect(request).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('shows the pack limit on the confirming fix itself, with no later render needed', async () => {
    const request = jest.fn<Request>(answer55);
    const pack = roadPack();
    const { result } = await drive(request, () => [pack], 2);
    expect(result.current).toEqual({ value: 65, unit: 'mph', source: 'pack' });
    jest.useRealTimers();
  });

  it('falls back to the live lookup with no pack, and clears when not wanted', async () => {
    const request = jest.fn<Request>(answer55);
    const { result, rerender, path } = await drive(request, () => [], 8);
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ value: 55, unit: 'mph', source: 'live' });
    await rerender({ fix: path[7], wanted: false });
    expect(result.current).toBeNull();
    jest.useRealTimers();
  });

  it('sends nothing while not wanted', async () => {
    const request = jest.fn<Request>();
    const { rerender } = await renderHook(
      ({ fix }: { fix?: Fix }) => useSpeedLimit(fix, false, { request, packsAt: () => [] }),
      { initialProps: { fix: undefined as Fix | undefined } },
    );
    for (const fix of fixes(10)) await rerender({ fix });
    expect(request).not.toHaveBeenCalled();
  });
});
