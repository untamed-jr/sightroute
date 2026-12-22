import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place } from '@sightroute/core';
import { act, renderHook } from '@testing-library/react-native';
import { createRelayClient, RelayUnavailableError } from '../src/api/relay';
import { forgetBusinessSearch, mergeBusinessResults } from '../src/routing/businessSearch';
import { clearNameMatchCache, hasBusiness, NAME_SEARCH_PAUSE_MS } from '../src/routing/nameMatches';
import { searchPlaces } from '../src/routing/searchPlaces';
import { SEARCH_DEBOUNCE_MS, usePlaceSearch } from '../src/routing/usePlaceSearch';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

const NEAR = { lat: 39.745123, lon: -75.548765 };

const place = (name: string, extra: Partial<Place> = {}): Place => ({
  id: `id-${name}`,
  name,
  label: `${name}, Wilmington, DE`,
  lat: 39.74,
  lon: -75.55,
  ...extra,
});

const STREET = place('Wawa Lane', { category: 'street', lat: 39.8 });
const TOWN = place('Wawa', { category: 'locality', lat: 39.9 });
const WAWA = place('Wawa', { id: 'overture:1', category: 'convenience_store', source: 'overture' });
const WAWA_2 = place('Wawa', {
  id: 'overture:2',
  category: 'convenience_store',
  source: 'overture',
  lat: 39.7,
});
const MARKET = place('Wawa Market', { id: 'overture:9', category: 'shop', source: 'overture' });
/** What the place-name lookup (Geoapify, or LocationIQ) finds. */
const NAMED = place('Wawa Fuel', { id: 'geoapify:7', category: 'service.vehicle.fuel' });

type Lookup = (text: string, near?: LatLng, signal?: AbortSignal) => Promise<Place[]>;
type Businesses = (text: string, near: LatLng, signal?: AbortSignal) => Promise<Place[] | null>;

function fakeClient(geocoded: Place[], found: Place[] | null = [WAWA]) {
  const autocomplete = jest.fn<Lookup>(async () => geocoded);
  const search = jest.fn<Lookup>(async () => geocoded);
  const placesByName = jest.fn<Lookup>(async () => [NAMED]);
  const businesses = jest.fn<Businesses>(async () => found);
  const client = { autocomplete, search, placesByName, businesses };
  return { client, autocomplete, search, placesByName, businesses };
}

beforeEach(() => clearNameMatchCache());

describe('relay client: businesses', () => {
  type FetchArgs = [input: string, init?: RequestInit];
  const realFetch = global.fetch;
  let fetchMock: jest.Mock<(...args: FetchArgs) => Promise<Response>>;
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const FEATURES = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-75.55, 39.74] },
        properties: {
          gid: 'overture:9',
          source: 'overture',
          name: 'Wawa',
          label: 'Wawa, 5 Market St',
          address: '5 Market St',
          category: ['shop'],
        },
      },
    ],
  };

  beforeEach(() => {
    fetchMock = jest.fn<(...args: FetchArgs) => Promise<Response>>();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('sends only the text, the rounded point and the language', async () => {
    fetchMock.mockImplementation(async () => respond(FEATURES));
    const client = createRelayClient('https://relay.example', 'token');
    const places = await client.businesses(' Wawa ', NEAR);
    expect(places).toEqual([
      expect.objectContaining({ name: 'Wawa', source: 'overture', address: '5 Market St' }),
    ]);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://relay.example/v1/business?text=Wawa&lat=39.75&lon=-75.55',
    );
    await createRelayClient('https://relay.example', 'token', () => 'es').businesses('Wawa', NEAR);
    expect(fetchMock.mock.calls[1]![0]).toBe(
      'https://relay.example/v1/business?text=Wawa&lat=39.75&lon=-75.55&lang=es',
    );
  });

  it('answers null from a relay without business search, [] on a rejection, and throws when busy', async () => {
    const client = createRelayClient('https://relay.example', 'token');
    fetchMock.mockImplementation(async () => respond({ error: 'not_found' }, 404));
    expect(await client.businesses('wawa', NEAR)).toBeNull();
    fetchMock.mockImplementation(async () => respond({ error: 'upstream_rejected' }, 400));
    expect(await client.businesses('wawa', NEAR)).toEqual([]);
    fetchMock.mockImplementation(async () => respond({ error: 'upstream_unavailable' }, 502));
    await expect(client.businesses('wawa', NEAR)).rejects.toBeInstanceOf(RelayUnavailableError);
  });
});

describe('mergeBusinessResults', () => {
  it('puts businesses first for a name, without repeats', () => {
    const dup = { ...WAWA, id: 'geoapify:1', source: undefined };
    expect(mergeBusinessResults('wawa m', [WAWA, MARKET], [STREET, dup])).toEqual([
      WAWA,
      MARKET,
      STREET,
    ]);
  });

  it('puts address results first for text that starts with a number', () => {
    expect(mergeBusinessResults('12 wawa', [WAWA], [STREET])).toEqual([STREET, WAWA]);
  });

  it('keeps a town named exactly what was typed on top', () => {
    expect(mergeBusinessResults('Wawa', [WAWA_2], [STREET, TOWN])).toEqual([TOWN, WAWA_2, STREET]);
  });
});

describe('hasBusiness', () => {
  it('counts business search results whatever their category', () => {
    expect(hasBusiness([place('x', { category: 'street', source: 'overture' })])).toBe(true);
  });
});

describe('searchPlaces with business search', () => {
  it('mixes businesses into suggestions without the name lookup', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET]);
    expect(await searchPlaces('wawa', { near: NEAR, client })).toEqual([WAWA, STREET]);
    expect(businesses).toHaveBeenCalledWith('wawa', NEAR, undefined);
    expect(placesByName).not.toHaveBeenCalled();
  });

  it('asks for businesses once per search, and remembers the answer', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET]);
    for (let i = 0; i < 2; i++) {
      expect(await searchPlaces('wawa', { full: true, near: NEAR, client })).toEqual([
        WAWA,
        STREET,
      ]);
    }
    expect(businesses).toHaveBeenCalledTimes(1);
    expect(placesByName).not.toHaveBeenCalled();
  });

  it('falls back to the place-name lookup with a relay that has no business search', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET], null);
    await searchPlaces('wawa', { full: true, near: NEAR, client });
    expect(placesByName).toHaveBeenCalledTimes(1);
    await searchPlaces('wawa store', { near: NEAR, client });
    // Learned for the session: no more business requests to that relay.
    expect(businesses).toHaveBeenCalledTimes(1);
    forgetBusinessSearch(client);
  });

  it('looks the text up as a place name when the index finds no business', async () => {
    const { client, placesByName } = fakeClient([STREET], []);
    expect(await searchPlaces('wawa fuel', { full: true, near: NEAR, client })).toEqual([
      NAMED,
      STREET,
    ]);
    expect(placesByName).toHaveBeenCalledTimes(1);
  });

  it('looks the text up as a place name when business search fails', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET]);
    businesses.mockRejectedValue(new RelayUnavailableError(undefined, 502));
    expect(await searchPlaces('wawa fuel', { full: true, near: NEAR, client })).toEqual([
      NAMED,
      STREET,
    ]);
    expect(placesByName).toHaveBeenCalledTimes(1);
  });

  it('skips the place-name lookup for a street address that was found', async () => {
    const { client, placesByName } = fakeClient([STREET], []);
    expect(await searchPlaces('12 wawa lane', { full: true, near: NEAR, client })).toEqual([
      STREET,
    ]);
    expect(placesByName).not.toHaveBeenCalled();
  });

  it('still shows address results when business search fails', async () => {
    const { client, businesses } = fakeClient([STREET]);
    businesses.mockRejectedValue(new RelayUnavailableError(undefined, 502));
    expect(await searchPlaces('wawa', { near: NEAR, client })).toEqual([STREET]);
  });

  it('asks no business search without a location', async () => {
    const { client, businesses } = fakeClient([STREET]);
    expect(await searchPlaces('wawa', { client })).toEqual([STREET]);
    expect(businesses).not.toHaveBeenCalled();
  });
});

describe('usePlaceSearch with business search', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function advance(ms: number) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  }

  it('finds businesses when the position arrives after the first answer', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET]);
    const { result, rerender } = await renderHook(
      ({ near }: { near: LatLng | undefined }) => usePlaceSearch('wawa', { client, near }),
      { initialProps: { near: undefined as LatLng | undefined } },
    );
    await advance(SEARCH_DEBOUNCE_MS);
    expect(result.current.results).toEqual([STREET]);
    expect(businesses).not.toHaveBeenCalled();
    await rerender({ near: NEAR });
    await advance(NAME_SEARCH_PAUSE_MS);
    expect(businesses).toHaveBeenCalledTimes(1);
    expect(result.current.results).toEqual([WAWA, STREET]);
    expect(placesByName).not.toHaveBeenCalled();
  });

  it('finds businesses when the position arrives long after typing stopped', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET]);
    const { result, rerender } = await renderHook(
      ({ near }: { near: LatLng | undefined }) => usePlaceSearch('wawa', { client, near }),
      { initialProps: { near: undefined as LatLng | undefined } },
    );
    await advance(SEARCH_DEBOUNCE_MS + NAME_SEARCH_PAUSE_MS);
    expect(result.current.results).toEqual([STREET]);
    expect(businesses).not.toHaveBeenCalled();
    await rerender({ near: NEAR });
    await advance(0);
    expect(businesses).toHaveBeenCalledTimes(1);
    expect(result.current.results).toEqual([WAWA, STREET]);
    expect(placesByName).not.toHaveBeenCalled();
  });

  it('asks again once when the first business search failed', async () => {
    const { client, businesses } = fakeClient([STREET]);
    businesses.mockRejectedValueOnce(new RelayUnavailableError(undefined, 502));
    const { result } = await renderHook(() => usePlaceSearch('wawa', { client, near: NEAR }));
    await advance(SEARCH_DEBOUNCE_MS);
    expect(result.current.results).toEqual([STREET]);
    await advance(NAME_SEARCH_PAUSE_MS);
    expect(businesses).toHaveBeenCalledTimes(2);
    expect(result.current.results).toEqual([WAWA, STREET]);
  });

  it('looks up a place name only once typing pauses, never per keystroke', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET], []);
    const { result, rerender } = await renderHook(
      ({ text }: { text: string }) => usePlaceSearch(text, { client, near: NEAR }),
      { initialProps: { text: 'waw' } },
    );
    await advance(SEARCH_DEBOUNCE_MS);
    await rerender({ text: 'wawa' });
    await advance(SEARCH_DEBOUNCE_MS);
    expect(result.current.results).toEqual([STREET]);
    expect(placesByName).not.toHaveBeenCalled();
    await advance(NAME_SEARCH_PAUSE_MS);
    expect(placesByName).toHaveBeenCalledTimes(1);
    expect(businesses.mock.calls.map((c) => c[0])).toEqual(['waw', 'wawa']);
    expect(result.current.results).toEqual([NAMED, STREET]);
  });
});
