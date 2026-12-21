import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place } from '@sightroute/core';
import { act, renderHook } from '@testing-library/react-native';
import * as relay from '../src/api/relay';
import { RelayUnavailableError } from '../src/api/relay';
import {
  clearNameMatchCache,
  hasBusiness,
  mergeNameMatches,
  NAME_SEARCH_PAUSE_MS,
} from '../src/routing/nameMatches';
import { searchPlaces } from '../src/routing/searchPlaces';
import { SEARCH_DEBOUNCE_MS, usePlaceSearch } from '../src/routing/usePlaceSearch';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

type Lookup = (text: string, near?: LatLng, signal?: AbortSignal) => Promise<Place[]>;

const NEAR = { lat: 37.7749, lon: -122.4194 };

const place = (name: string, category?: string, lat = 37.76, lon = -122.41): Place => ({
  id: `${name}-${category ?? ''}`,
  name,
  label: `${name}, San Francisco, CA`,
  lat,
  lon,
  ...(category === undefined ? {} : { category }),
});

const STREET = place('Rosa Street', 'street');
const CITY = place('Rosamond', 'locality');
const TACOS = place("Rosa's Tacos", 'catering.fast_food');

function fakeClient(geocoded: Place[], named: Place[] = [TACOS]) {
  const autocomplete = jest.fn<Lookup>(async () => geocoded);
  const search = jest.fn<Lookup>(async () => geocoded);
  const placesByName = jest.fn<Lookup>(async () => named);
  return { client: { autocomplete, search, placesByName }, autocomplete, search, placesByName };
}

beforeEach(() => clearNameMatchCache());

describe('hasBusiness', () => {
  it('counts venues and categorised places, not addresses, streets or areas', () => {
    expect(hasBusiness([])).toBe(false);
    for (const layer of [
      'address',
      'street',
      'postalcode',
      'neighbourhood',
      'borough',
      'locality',
      'county',
      'region',
      'country',
      'building',
      'building.residential',
      'highway.residential',
      'populated_place',
      'administrative',
      'postal_code',
      'parking.cars',
    ]) {
      expect(hasBusiness([place('x', layer)])).toBe(false);
    }
    expect(hasBusiness([place('x')])).toBe(false);
    expect(hasBusiness([place('x', 'venue')])).toBe(true);
    expect(hasBusiness([STREET, place('x', 'catering.cafe')])).toBe(true);
    expect(hasBusiness([place('x', 'commercial.supermarket')])).toBe(true);
  });
});

describe('mergeNameMatches', () => {
  it('puts name matches first and drops repeats by id or by name a few meters apart', () => {
    const same = { ...TACOS, id: 'other', name: "ROSA'S TACOS", lat: TACOS.lat + 0.0002 };
    const farNamesake = { ...TACOS, id: 'far', lat: TACOS.lat + 0.05 };
    expect(mergeNameMatches([TACOS, farNamesake], [STREET, same, TACOS, CITY])).toEqual([
      TACOS,
      farNamesake,
      STREET,
      CITY,
    ]);
  });
});

describe('searchPlaces (the search key and CarPlay)', () => {
  it('adds name matches to a full search that found no business', async () => {
    const { client, search, placesByName } = fakeClient([STREET, CITY]);
    const places = await searchPlaces('rosas tacos', { full: true, near: NEAR, client });
    expect(search).toHaveBeenCalledTimes(1);
    expect(placesByName).toHaveBeenCalledWith('rosas tacos', NEAR, undefined);
    expect(places).toEqual([TACOS, STREET, CITY]);
  });

  it('asks nothing more when the search found a business, or with no location', async () => {
    const found = fakeClient([STREET, place('Rosa Cafe', 'catering.cafe')]);
    await searchPlaces('rosa', { full: true, near: NEAR, client: found.client });
    expect(found.placesByName).not.toHaveBeenCalled();

    const nowhere = fakeClient([STREET]);
    expect(await searchPlaces('rosa', { full: true, client: nowhere.client })).toEqual([STREET]);
    expect(nowhere.placesByName).not.toHaveBeenCalled();
  });

  it('never asks while typing (autocomplete), however empty', async () => {
    const { client, placesByName } = fakeClient([]);
    expect(await searchPlaces('rosas', { near: NEAR, client })).toEqual([]);
    expect(placesByName).not.toHaveBeenCalled();
  });

  it('keeps the search results when the name lookup fails', async () => {
    const { client, placesByName } = fakeClient([STREET]);
    placesByName.mockRejectedValue(new RelayUnavailableError(undefined, 429));
    expect(await searchPlaces('rosas tacos', { full: true, near: NEAR, client })).toEqual([STREET]);
  });

  it('asks once per text and area, so the search key after a pause costs nothing more', async () => {
    const { client, placesByName } = fakeClient([STREET]);
    await searchPlaces('Rosas Tacos', { full: true, near: NEAR, client });
    await searchPlaces(' rosas tacos ', {
      full: true,
      near: { lat: 37.7741, lon: -122.4191 },
      client,
    });
    expect(placesByName).toHaveBeenCalledTimes(1);
    await searchPlaces('rosas tacos', { full: true, near: { lat: 40.7, lon: -74 }, client });
    expect(placesByName).toHaveBeenCalledTimes(2);
  });
});

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

describe('usePlaceSearch name matches while typing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it(`asks by name only after typing pauses for ${NAME_SEARCH_PAUSE_MS} ms more, and shows them first`, async () => {
    const { client, autocomplete, placesByName } = fakeClient([STREET]);
    const { result, rerender } = await renderHook(
      ({ text }: { text: string }) => usePlaceSearch(text, { client, near: NEAR }),
      { initialProps: { text: 'rosa' } },
    );
    await advance(SEARCH_DEBOUNCE_MS);
    expect(autocomplete).toHaveBeenCalledTimes(1);
    expect(result.current.results).toEqual([STREET]);
    await advance(NAME_SEARCH_PAUSE_MS - 1);
    expect(placesByName).not.toHaveBeenCalled();

    // A keystroke before the pause is up cancels it.
    await rerender({ text: 'rosas' });
    await advance(SEARCH_DEBOUNCE_MS + NAME_SEARCH_PAUSE_MS - 1);
    expect(placesByName).not.toHaveBeenCalled();
    await advance(1);
    expect(placesByName).toHaveBeenCalledTimes(1);
    expect(placesByName.mock.calls[0]![0]).toBe('rosas');
    expect(result.current.results).toEqual([TACOS, STREET]);
    expect(result.current.status).toBe('ready');
  });

  it('asks straight away on the search key, and not again after it', async () => {
    const { client, search, placesByName } = fakeClient([STREET]);
    const { result } = await renderHook(() =>
      usePlaceSearch('rosas tacos', { client, near: NEAR }),
    );
    await act(async () => result.current.submit());
    await advance(0);
    expect(search).toHaveBeenCalledTimes(1);
    expect(placesByName).toHaveBeenCalledTimes(1);
    expect(result.current.results).toEqual([TACOS, STREET]);
    await advance(NAME_SEARCH_PAUSE_MS * 3);
    expect(placesByName).toHaveBeenCalledTimes(1);
  });

  it('uses the app’s relay client when none is given, as the search screen does', async () => {
    const { client, placesByName } = fakeClient([STREET]);
    const spy = jest.spyOn(relay, 'getRelayClient').mockReturnValue(client as never);
    try {
      const { result } = await renderHook(() => usePlaceSearch('rosas', { near: NEAR }));
      await advance(SEARCH_DEBOUNCE_MS + NAME_SEARCH_PAUSE_MS);
      expect(placesByName).toHaveBeenCalledTimes(1);
      expect(result.current.results).toEqual([TACOS, STREET]);
    } finally {
      spy.mockRestore();
    }
  });

  it('asks nothing when the suggestions already hold a business', async () => {
    const { client, placesByName } = fakeClient([TACOS]);
    await renderHook(() => usePlaceSearch('rosas', { client, near: NEAR }));
    await advance(SEARCH_DEBOUNCE_MS + NAME_SEARCH_PAUSE_MS * 2);
    expect(placesByName).not.toHaveBeenCalled();
  });
});
