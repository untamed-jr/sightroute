import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Location from 'expo-location';

import { getLocationAccess, requestLocationAccess } from '../src/nav/locationRequest';

jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
}));

const get = jest.mocked(Location.getForegroundPermissionsAsync);
const request = jest.mocked(Location.requestForegroundPermissionsAsync);
const answer = (status: string) =>
  ({ status, granted: status === 'granted' }) as Location.LocationPermissionResponse;

beforeEach(() => {
  jest.resetAllMocks();
});

describe('location access', () => {
  it.each(['granted', 'denied', 'undetermined'])('reads %s without asking', async (status) => {
    get.mockResolvedValue(answer(status));
    expect(await getLocationAccess()).toBe(status);
    expect(request).not.toHaveBeenCalled();
  });

  it('counts a failed read as denied, and a failed request as not granted', async () => {
    get.mockRejectedValue(new Error('x'));
    request.mockRejectedValue(new Error('x'));
    expect(await getLocationAccess()).toBe('denied');
    expect(await requestLocationAccess()).toBe(false);
  });

  it('answers the car and the phone alike when iOS answers only the latest request', async () => {
    request.mockReturnValueOnce(new Promise(() => undefined));
    request.mockResolvedValueOnce(answer('granted'));
    const first = requestLocationAccess();
    const second = requestLocationAccess();
    expect(await Promise.all([first, second])).toEqual([true, true]);
  });
});
