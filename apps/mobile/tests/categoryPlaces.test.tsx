import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place, PlaceCategory } from '@sightroute/core';
import { renderHook, waitFor } from '@testing-library/react-native';
import { RelayUnavailableError } from '../src/api/relay';
import { useCategoryPlaces } from '../src/routing/useCategoryPlaces';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('expo-location', () => ({
  PermissionStatus: { GRANTED: 'granted' },
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
  // Permission was just granted: no cached fix yet.
  getLastKnownPositionAsync: jest.fn(async () => null),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 37.774929, longitude: -122.419416 },
  })),
}));

type PlacesFn = (category: PlaceCategory, near: LatLng, signal?: AbortSignal) => Promise<Place[]>;

const HERE = { lat: 37.774929, lon: -122.419416 };
const at = (id: string, lat: number, lon: number): Place => ({ id, name: id, label: id, lat, lon });
const FAR = at('far', 37.79, -122.419416);
const NEAR = at('near', 37.776, -122.419416);

function setup(places: PlacesFn, near: LatLng | null = HERE) {
  const fn = jest.fn<PlacesFn>(places);
  const options = { client: { places: fn }, getNear: async () => near ?? undefined };
  return { fn, options };
}

describe('useCategoryPlaces', () => {
  let places: ReturnType<typeof setup>;
  beforeEach(() => {
    places = setup(async () => [FAR, NEAR]);
  });

  it('asks for nothing until a category is chosen', async () => {
    const { result } = await renderHook(() => useCategoryPlaces(null, places.options));
    expect(result.current.status).toBe('idle');
    expect(places.fn).not.toHaveBeenCalled();
  });

  it('lists places nearest first, with distances measured from the precise position', async () => {
    const { result } = await renderHook(() => useCategoryPlaces('gas', places.options));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(places.fn).toHaveBeenCalledWith('gas', HERE, expect.anything());
    expect(result.current.results.map((r) => r.place.id)).toEqual(['near', 'far']);
    expect(result.current.results[0]!.distanceMeters).toBeCloseTo(119, 0);
    // Places carry no distance of their own, so recents never store one.
    expect(result.current.results[0]!.place).toEqual(NEAR);
  });

  it('reuses the answer when a chip is chosen again, and asks again on retry', async () => {
    const { result, rerender } = await renderHook(
      ({ category }: { category: PlaceCategory | null }) =>
        useCategoryPlaces(category, places.options),
      { initialProps: { category: 'coffee' as PlaceCategory | null } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await rerender({ category: null });
    expect(result.current.status).toBe('idle');
    await rerender({ category: 'coffee' });
    expect(result.current.status).toBe('ready');
    expect(places.fn).toHaveBeenCalledTimes(1);

    await rerender({ category: 'parking' });
    await waitFor(() => expect(places.fn).toHaveBeenCalledTimes(2));

    result.current.retry();
    await waitFor(() => expect(places.fn).toHaveBeenCalledTimes(3));
  });

  it('says when nothing was found', async () => {
    const empty = setup(async () => []);
    const { result } = await renderHook(() => useCategoryPlaces('groceries', empty.options));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.results).toEqual([]);
  });

  it('reports an error when the relay is unavailable', async () => {
    const down = setup(async () => {
      throw new RelayUnavailableError(undefined, 502);
    });
    const { result } = await renderHook(() => useCategoryPlaces('food', down.options));
    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  it('takes a fresh fix when the phone has no recent one', async () => {
    const { result } = await renderHook(() =>
      useCategoryPlaces('gas', { client: places.options.client }),
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(places.fn).toHaveBeenCalledWith('gas', HERE, expect.anything());
  });

  it('asks for location, without calling the relay, when the position is unknown', async () => {
    const nowhere = setup(async () => [NEAR], null);
    const { result } = await renderHook(() => useCategoryPlaces('gas', nowhere.options));
    await waitFor(() => expect(result.current.status).toBe('no_location'));
    expect(nowhere.fn).not.toHaveBeenCalled();
  });
});
