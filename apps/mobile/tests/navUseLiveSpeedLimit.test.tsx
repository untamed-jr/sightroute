import { describe, expect, it, jest } from '@jest/globals';
import { destinationPoint, type Fix } from '@sightroute/core';
import { act, renderHook } from '@testing-library/react-native';

import type { SpeedLimitAnswer, TracePoint } from '../src/api/relay';
import { useLiveSpeedLimit } from '../src/nav/useLiveSpeedLimit';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

type Request = (trace: TracePoint[], signal: AbortSignal) => Promise<SpeedLimitAnswer>;

function fixes(n: number): Fix[] {
  let at = { lat: 38.5, lon: -121.5 };
  return Array.from({ length: n }, (_, i) => {
    at = destinationPoint(at, 0, 30);
    return { lat: at.lat, lon: at.lon, accuracy: 5, heading: 0, speed: 30, timestamp: i * 1000 };
  });
}

describe('useLiveSpeedLimit', () => {
  it('asks with the trip’s fixes while wanted, shows the answer, and clears when not wanted', async () => {
    const signals: AbortSignal[] = [];
    const request = jest.fn<Request>(async (trace, signal) => {
      signals.push(signal);
      return {
        limit: { value: 55, unit: 'mph' },
        roadClass: 'primary',
        shape: trace.map(({ lat, lon }) => ({ lat, lon })),
      };
    });
    const path = fixes(4);
    const { result, rerender } = await renderHook(
      ({ fix, wanted }: { fix?: Fix; wanted: boolean }) => useLiveSpeedLimit(fix, wanted, request),
      { initialProps: { fix: undefined as Fix | undefined, wanted: true } },
    );
    for (const fix of path) await rerender({ fix, wanted: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ value: 55, unit: 'mph' });

    await rerender({ fix: path[3], wanted: false });
    expect(result.current).toBeNull();
  });

  it('sends nothing while not wanted', async () => {
    const request = jest.fn<Request>();
    const { rerender } = await renderHook(
      ({ fix }: { fix?: Fix }) => useLiveSpeedLimit(fix, false, request),
      { initialProps: { fix: undefined as Fix | undefined } },
    );
    for (const fix of fixes(10)) await rerender({ fix });
    expect(request).not.toHaveBeenCalled();
  });
});
