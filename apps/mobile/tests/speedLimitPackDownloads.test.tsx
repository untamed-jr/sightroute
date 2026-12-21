import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';

import { getPackManager } from '../src/speedLimits/packs';
import { PARKED_CHECK_MS, useSpeedLimitPackDownloads } from '../src/speedLimits/useSpeedLimit';

jest.mock('../src/speedLimits/packs', () => {
  const manager = { noteLocation: jest.fn(async () => undefined) };
  return { getPackManager: () => manager };
});

const noteLocation = jest.mocked(getPackManager().noteLocation);

beforeEach(() => {
  jest.useFakeTimers();
  noteLocation.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

it('keeps passing on the place of a phone that is not moving, until it unmounts', async () => {
  const home = { lat: 34.05, lon: -118.24 };
  const { unmount } = await renderHook(() => useSpeedLimitPackDownloads(home));
  expect(noteLocation).toHaveBeenCalledTimes(1);
  await act(async () => {
    jest.advanceTimersByTime(PARKED_CHECK_MS * 2);
  });
  expect(noteLocation).toHaveBeenCalledTimes(3);
  expect(noteLocation).toHaveBeenLastCalledWith(home);
  await unmount();
  jest.advanceTimersByTime(PARKED_CHECK_MS * 2);
  expect(noteLocation).toHaveBeenCalledTimes(3);
});
