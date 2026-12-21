import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place } from '@sightroute/core';
import { act, renderHook } from '@testing-library/react-native';
import { createRelayClient, RelayUnavailableError } from '../src/api/relay';
import {
  FALLBACK_BELOW,
  forgetBusinessSearch,
  mergeBusinessResults,
} from '../src/routing/businessSearch';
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
const TOMTOM = place('Wawa Market', { id: 'tomtom:9', category: 'shop', source: 'tomtom' });

type Lookup = (text: string, near?: LatLng, signal?: AbortSignal) => Promise<Place[]>;
type Businesses = (
  text: string,
  near: LatLng,
  options?: { fallback?: boolean },
  signal?: AbortSignal,
) => Promise<Place[] | null>;

function fakeClient(
  geocoded: Place[],
  answer: (fallback: boolean) => Place[] | null = (fallback) =>
    fallback ? [WAWA, TOMTOM] : [WAWA],
) {
  const autocomplete = jest.fn<Lookup>(async () => geocoded);
  const search = jest.fn<Lookup>(async () => geocoded);
  const placesByName = jest.fn<Lookup>(async () => []);
  const businesses = jest.fn<Businesses>(async (_t, _n, options) =>
    answer(options?.fallback === true),
  );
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
          gid: 'tomtom:9',
          source: 'tomtom',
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

  it('sends the text and the rounded point, and fallback only when allowed', async () => {
    fetchMock.mockImplementation(async () => respond(FEATURES));
    const client = createRelayClient('https://relay.example', 'token');
    const places = await client.businesses(' Wawa ', NEAR);
    expect(places).toEqual([
      expect.objectContaining({ name: 'Wawa', source: 'tomtom', address: '5 Market St' }),
    ]);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://relay.example/v1/business?text=Wawa&lat=39.75&lon=-75.55',
    );
    await createRelayClient('https://relay.example', 'token', () => 'es').businesses('Wawa', NEAR, {
      fallback: true,
    });
    expect(fetchMock.mock.calls[1]![0]).toBe(
      'https://relay.example/v1/business?text=Wawa&lat=39.75&lon=-75.55&fallback=1&lang=es',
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
    expect(mergeBusinessResults('wawa m', [WAWA, TOMTOM], [STREET, dup])).toEqual([
      WAWA,
      TOMTOM,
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
  it('mixes businesses into suggestions without the fallback or the name lookup', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET]);
    expect(await searchPlaces('wawa', { near: NEAR, client })).toEqual([WAWA, STREET]);
    expect(businesses).toHaveBeenCalledWith('wawa', NEAR, { fallback: false }, undefined);
    expect(placesByName).not.toHaveBeenCalled();
  });

  it('allows the fallback on a full search with few businesses, and never keeps a TomTom answer', async () => {
    const { client, businesses } = fakeClient([STREET]);
    const first = await searchPlaces('wawa', { full: true, near: NEAR, client });
    expect(first).toEqual([WAWA, TOMTOM, STREET]);
    expect(businesses.mock.calls.map((c) => c[2])).toEqual([
      { fallback: false },
      { fallback: true },
    ]);
    await searchPlaces('wawa', { full: true, near: NEAR, client });
    // The index answer is remembered; the one holding a TomTom place is asked again.
    expect(businesses.mock.calls.map((c) => c[2])).toEqual([
      { fallback: false },
      { fallback: true },
      { fallback: true },
    ]);
  });

  it(`skips the fallback with ${FALLBACK_BELOW} businesses or more`, async () => {
    const many = [WAWA, WAWA_2, { ...WAWA, id: 'overture:3', lat: 39.6 }];
    const { client, businesses } = fakeClient([STREET], () => many);
    await searchPlaces('wawa', { full: true, near: NEAR, client });
    expect(businesses).toHaveBeenCalledTimes(1);
  });

  it('falls back to the place-name lookup with a relay that has no business search', async () => {
    const { client, businesses, placesByName } = fakeClient([STREET], () => null);
    await searchPlaces('wawa', { full: true, near: NEAR, client });
    expect(placesByName).toHaveBeenCalledTimes(1);
    await searchPlaces('wawa store', { near: NEAR, client });
    // Learned for the session: no more business requests to that relay.
    expect(businesses).toHaveBeenCalledTimes(1);
    forgetBusinessSearch(client);
  });

  it('keeps the old name lookup when business search finds no business at all', async () => {
    const { client, placesByName } = fakeClient([STREET], () => []);
    await searchPlaces('rosas tacos', { full: true, near: NEAR, client });
    expect(placesByName).toHaveBeenCalledTimes(1);
  });

  it('never asks the fallback when the caller turns it off (CarPlay)', async () => {
    const { client, businesses } = fakeClient([STREET]);
    await searchPlaces('wawa', { full: true, near: NEAR, client, fallback: false });
    expect(businesses.mock.calls.map((c) => c[2])).toEqual([{ fallback: false }]);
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

  it('asks for the fallback only once typing pauses, never per keystroke', async () => {
    const { client, businesses } = fakeClient([STREET]);
    const { result, rerender } = await renderHook(
      ({ text }: { text: string }) => usePlaceSearch(text, { client, near: NEAR }),
      { initialProps: { text: 'waw' } },
    );
    await advance(SEARCH_DEBOUNCE_MS);
    await rerender({ text: 'wawa' });
    await advance(SEARCH_DEBOUNCE_MS);
    expect(businesses.mock.calls.map((c) => [c[0], c[2]])).toEqual([
      ['waw', { fallback: false }],
      ['wawa', { fallback: false }],
    ]);
    expect(result.current.results).toEqual([WAWA, STREET]);
    await advance(NAME_SEARCH_PAUSE_MS);
    expect(businesses.mock.calls.at(-1)?.[2]).toEqual({ fallback: true });
    expect(result.current.results).toEqual([WAWA, TOMTOM, STREET]);
  });
});
