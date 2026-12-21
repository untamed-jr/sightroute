import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place } from '@sightroute/core';
import { RelayUnavailableError } from '../src/api/relay';
import { setLanguagePreference } from '../src/i18n/language';
import { SEARCH_CACHE_SIZE, SEARCH_CACHE_TTL_MS, searchPlaces } from '../src/routing/searchPlaces';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

type SearchFn = (text: string, near?: LatLng, signal?: AbortSignal) => Promise<Place[]>;

const NEAR = { lat: 37.7749, lon: -122.4194 };
const CAFE: Place = {
  id: 'cafe',
  name: 'Blue Bottle',
  label: 'Blue Bottle, San Francisco',
  lat: 37.78,
  lon: -122.41,
  category: 'catering.cafe',
};

function fakeClient(answer: Place[] = [CAFE]) {
  const autocomplete = jest.fn<SearchFn>(async () => answer);
  const search = jest.fn<SearchFn>(async () => answer);
  return { client: { autocomplete, search }, autocomplete, search };
}

afterEach(() => {
  jest.useRealTimers();
  setLanguagePreference('system');
});

describe('searchPlaces session cache', () => {
  it('answers a repeated query from memory, ignoring case and spaces', async () => {
    const { client, autocomplete } = fakeClient();
    expect(await searchPlaces('Blue Bottle', { near: NEAR, client })).toEqual([CAFE]);
    expect(await searchPlaces('  blue bottle ', { near: NEAR, client })).toEqual([CAFE]);
    expect(autocomplete).toHaveBeenCalledTimes(1);
  });

  it('shares an answer only within the same ~1 km area, as the relay rounds it', async () => {
    const { client, autocomplete } = fakeClient();
    await searchPlaces('blue bottle', { near: NEAR, client });
    await searchPlaces('blue bottle', { near: { lat: 37.7741, lon: -122.4191 }, client });
    expect(autocomplete).toHaveBeenCalledTimes(1);
    await searchPlaces('blue bottle', { near: { lat: 40.7, lon: -74 }, client });
    await searchPlaces('blue bottle', { client });
    expect(autocomplete).toHaveBeenCalledTimes(3);
  });

  it('keeps suggestions and full searches apart', async () => {
    const { client, autocomplete, search } = fakeClient();
    await searchPlaces('blue bottle', { near: NEAR, client });
    await searchPlaces('blue bottle', { full: true, near: NEAR, client });
    await searchPlaces('blue bottle', { full: true, near: NEAR, client });
    expect(autocomplete).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('asks again in another language', async () => {
    const { client, autocomplete } = fakeClient();
    setLanguagePreference('en');
    await searchPlaces('cafe', { near: NEAR, client });
    setLanguagePreference('es');
    await searchPlaces('cafe', { near: NEAR, client });
    expect(autocomplete).toHaveBeenCalledTimes(2);
  });

  it('never keeps a failure or an abort, so Retry really asks again', async () => {
    const { client, autocomplete } = fakeClient();
    autocomplete.mockRejectedValueOnce(new RelayUnavailableError(undefined, 502));
    await expect(searchPlaces('blue bottle', { near: NEAR, client })).rejects.toThrow();
    const controller = new AbortController();
    autocomplete.mockImplementationOnce(async () => {
      controller.abort();
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    });
    await expect(
      searchPlaces('blue bottle', { near: NEAR, client, signal: controller.signal }),
    ).rejects.toThrow('Aborted');
    expect(await searchPlaces('blue bottle', { near: NEAR, client })).toEqual([CAFE]);
    expect(autocomplete).toHaveBeenCalledTimes(3);
  });

  it(`forgets an answer after ${SEARCH_CACHE_TTL_MS / 60_000} minutes`, async () => {
    jest.useFakeTimers();
    const { client, autocomplete } = fakeClient();
    await searchPlaces('blue bottle', { near: NEAR, client });
    jest.setSystemTime(Date.now() + SEARCH_CACHE_TTL_MS + 1);
    await searchPlaces('blue bottle', { near: NEAR, client });
    expect(autocomplete).toHaveBeenCalledTimes(2);
  });

  it(`keeps at most ${SEARCH_CACHE_SIZE} queries, dropping the oldest`, async () => {
    const { client, autocomplete } = fakeClient();
    for (let i = 0; i <= SEARCH_CACHE_SIZE; i++) {
      await searchPlaces(`place ${i}`, { near: NEAR, client });
    }
    await searchPlaces(`place ${SEARCH_CACHE_SIZE}`, { near: NEAR, client });
    expect(autocomplete).toHaveBeenCalledTimes(SEARCH_CACHE_SIZE + 1);
    await searchPlaces('place 0', { near: NEAR, client });
    expect(autocomplete).toHaveBeenCalledTimes(SEARCH_CACHE_SIZE + 2);
  });

  it('keeps each client’s answers to itself', async () => {
    const a = fakeClient();
    const b = fakeClient([]);
    await searchPlaces('blue bottle', { near: NEAR, client: a.client });
    expect(await searchPlaces('blue bottle', { near: NEAR, client: b.client })).toEqual([]);
    expect(b.autocomplete).toHaveBeenCalledTimes(1);
  });
});
