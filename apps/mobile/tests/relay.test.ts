import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NoRouteError, ValhallaError, type RouteRequest } from '@sightroute/core';
import { createRelayClient, getRelayClient, RelayUnavailableError } from '../src/api/relay';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { relayUrl: 'https://relay.test', relayToken: 'tok' } } },
}));

type FetchArgs = [input: string, init?: RequestInit];
type FetchMock = jest.Mock<(...args: FetchArgs) => Promise<Response>>;

const BASE = 'https://relay.example/';
const TOKEN = 'secret-token';

const realFetch = global.fetch;
let fetchMock: FetchMock;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const VALHALLA_OK = {
  id: 'sightroute',
  trip: {
    status: 0,
    units: 'miles',
    summary: { length: 1, time: 120 },
    legs: [
      {
        shape: '_p~iF~ps|U_ulLnnqC',
        maneuvers: [
          {
            type: 1,
            instruction: 'Drive north.',
            begin_shape_index: 0,
            end_shape_index: 1,
            length: 1,
            time: 120,
          },
          {
            type: 4,
            instruction: 'You have arrived.',
            begin_shape_index: 1,
            end_shape_index: 1,
            length: 0,
            time: 0,
          },
        ],
      },
    ],
  },
};

const PELIAS_OK = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.4194, 37.7749] },
      properties: { gid: 'osm:venue:1', name: 'City Hall', label: 'City Hall, San Francisco, CA' },
    },
  ],
};

const REQ: RouteRequest = {
  origin: { lat: 37.774929, lon: -122.419416 },
  destination: { lat: 37.8, lon: -122.4 },
};

function lastCall(): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error('fetch was not called');
  return { url: call[0], init: call[1] ?? {} };
}

function headerNames(init: RequestInit): string[] {
  return [...new Headers(init.headers).keys()].sort();
}

describe('relay client', () => {
  beforeEach(() => {
    fetchMock = jest.fn<(...args: FetchArgs) => Promise<Response>>();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  it('posts a Valhalla request and parses the routes', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(VALHALLA_OK));
    const client = createRelayClient(BASE, TOKEN);
    const routes = await client.route({ ...REQ, alternates: 2, units: 'metric' });

    expect(routes).toHaveLength(1);
    expect(routes[0]!.durationSeconds).toBe(120);
    const { url, init } = lastCall();
    expect(url).toBe('https://relay.example/v1/route');
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.costing).toBe('auto');
    expect(body.alternates).toBe(2);
    expect(body.units).toBe('kilometers');
  });

  it('passes on the request for road classes, and reads the service roads', async () => {
    const [leg] = VALHALLA_OK.trip.legs;
    const legs = [{ ...leg, service_roads: [[0, 1]] }];
    fetchMock.mockResolvedValue(jsonResponse({ trip: { ...VALHALLA_OK.trip, legs } }));
    const [route] = await createRelayClient(BASE, TOKEN).route({ ...REQ, roadClasses: true });
    expect(JSON.parse(String(lastCall().init.body))).toMatchObject({ road_classes: true });
    expect(route?.serviceRoads).toEqual([{ beginShapeIndex: 0, endShapeIndex: 1 }]);
  });

  it('headers include the token and never anything else identifying', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(VALHALLA_OK));
    const client = createRelayClient(BASE, TOKEN);
    await client.route(REQ);
    let { url, init } = lastCall();
    expect(new Headers(init.headers).get('X-Sightroute-Client')).toBe(TOKEN);
    expect(headerNames(init)).toEqual(['accept', 'content-type', 'x-sightroute-client']);
    expect(init.credentials).toBe('omit');
    expect(url).not.toContain(TOKEN);

    fetchMock.mockImplementation(async () => jsonResponse(PELIAS_OK));
    await client.autocomplete('City Hall', { lat: 37.774929, lon: -122.419416 });
    ({ url, init } = lastCall());
    expect(new Headers(init.headers).get('X-Sightroute-Client')).toBe(TOKEN);
    expect(headerNames(init)).toEqual(['accept', 'x-sightroute-client']);
    expect(init.credentials).toBe('omit');
    expect(url).not.toContain(TOKEN);
  });

  it('rounds the search bias to 2 decimals and sends only text, lat and lon', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(PELIAS_OK));
    const client = createRelayClient(BASE, TOKEN);
    const places = await client.autocomplete('  City Hall  ', {
      lat: 37.774929,
      lon: -122.419416,
    });

    expect(places).toEqual([
      {
        id: 'osm:venue:1',
        name: 'City Hall',
        label: 'City Hall, San Francisco, CA',
        lat: 37.7749,
        lon: -122.4194,
      },
    ]);
    expect(lastCall().url).toBe(
      'https://relay.example/v1/autocomplete?text=City%20Hall&lat=37.77&lon=-122.42',
    );

    await client.search('pizza & beer');
    expect(lastCall().url).toBe('https://relay.example/v1/search?text=pizza%20%26%20beer');
  });

  it('caps search text at 200 characters and skips empty text', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(PELIAS_OK));
    const client = createRelayClient(BASE, TOKEN);
    await client.search('a'.repeat(250));
    expect(lastCall().url).toBe(`https://relay.example/v1/search?text=${'a'.repeat(200)}`);

    fetchMock.mockClear();
    expect(await client.autocomplete('   ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reverse-geocodes the tapped point at 4 decimals and returns the first place', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(PELIAS_OK));
    const client = createRelayClient(BASE, TOKEN);
    const place = await client.reverse({ lat: 37.7749295, lon: -122.4194155 });
    expect(place?.name).toBe('City Hall');
    expect(lastCall().url).toBe('https://relay.example/v1/reverse?lat=37.7749&lon=-122.4194');

    fetchMock.mockImplementation(async () =>
      jsonResponse({ type: 'FeatureCollection', features: [] }),
    );
    expect(await client.reverse({ lat: 1, lon: 2 })).toBeNull();
  });

  it('asks for a category around the point rounded to 2 decimals, and nothing else', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(PELIAS_OK));
    const client = createRelayClient(BASE, TOKEN);
    const places = await client.places('ev_charging', { lat: 37.774929, lon: -122.419416 });
    expect(places.map((p) => p.name)).toEqual(['City Hall']);
    const { url, init } = lastCall();
    expect(url).toBe('https://relay.example/v1/places?category=ev_charging&lat=37.77&lon=-122.42');
    expect(init.method).toBe('GET');
    expect(headerNames(init)).toEqual(['accept', 'x-sightroute-client']);

    fetchMock.mockClear();
    expect(await client.places('gas', { lat: Number.NaN, lon: 0 })).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats a rejected or failed category search as unavailable, not as nothing nearby', async () => {
    const client = createRelayClient(BASE, TOKEN);
    const near = { lat: 37.77, lon: -122.42 };
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'upstream_rejected' }, 400));
    await expect(client.places('gas', near)).rejects.toBeInstanceOf(RelayUnavailableError);
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'rate_limited' }, 429));
    await expect(client.places('gas', near)).rejects.toMatchObject({ status: 429 });
  });

  it('maps network failure to RelayUnavailableError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const client = createRelayClient(BASE, TOKEN);
    await expect(client.route(REQ)).rejects.toBeInstanceOf(RelayUnavailableError);
    await expect(client.autocomplete('City Hall')).rejects.toBeInstanceOf(RelayUnavailableError);
    await expect(client.reverse({ lat: 1, lon: 2 })).rejects.toBeInstanceOf(RelayUnavailableError);
  });

  it.each([401, 429, 404, 413, 500, 502, 503])(
    'maps HTTP %i to RelayUnavailableError with the status',
    async (status) => {
      fetchMock.mockImplementation(async () => jsonResponse({ error: 'x' }, status));
      const client = createRelayClient(BASE, TOKEN);
      const err = await client.route(REQ).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(RelayUnavailableError);
      expect((err as RelayUnavailableError).status).toBe(status);
    },
  );

  it('maps an unreadable 200 to RelayUnavailableError', async () => {
    fetchMock.mockImplementation(async () => new Response('<html>oops</html>', { status: 200 }));
    const client = createRelayClient(BASE, TOKEN);
    await expect(client.route(REQ)).rejects.toBeInstanceOf(RelayUnavailableError);
    fetchMock.mockImplementation(async () => jsonResponse({ nope: true }));
    await expect(client.search('City Hall')).rejects.toBeInstanceOf(RelayUnavailableError);
  });

  it('maps 400 with Valhalla code 442 or 171 to NoRouteError', async () => {
    const client = createRelayClient(BASE, TOKEN);
    for (const code of [442, 171]) {
      fetchMock.mockImplementation(async () =>
        jsonResponse({ error: 'upstream_rejected', code }, 400),
      );
      await expect(client.route(REQ)).rejects.toBeInstanceOf(NoRouteError);
    }
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'upstream_rejected' }, 400));
    await expect(client.route(REQ)).rejects.toBeInstanceOf(NoRouteError);
  });

  it('maps 400 with another Valhalla code to ValhallaError', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ error: 'upstream_rejected', code: 154 }, 400),
    );
    const client = createRelayClient(BASE, TOKEN);
    const err = await client.route(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValhallaError);
    expect((err as ValhallaError).code).toBe(154);
    expect((err as ValhallaError).noRoute).toBe(false);
  });

  it('treats a rejected search as no results, and other 400s as unavailable', async () => {
    const client = createRelayClient(BASE, TOKEN);
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'upstream_rejected' }, 400));
    expect(await client.search('City Hall')).toEqual([]);
    expect(await client.reverse({ lat: 1, lon: 2 })).toBeNull();

    fetchMock.mockImplementation(async () => jsonResponse({ error: 'invalid_request' }, 400));
    await expect(client.route(REQ)).rejects.toBeInstanceOf(RelayUnavailableError);
  });

  it('times out after 15 s with RelayUnavailableError', async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
          );
        }),
    );
    const client = createRelayClient(BASE, TOKEN);
    const pending = client.route(REQ).catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(14_999);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toBeInstanceOf(RelayUnavailableError);
  });

  it("rethrows the caller's abort as-is", async () => {
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
          );
        }),
    );
    const client = createRelayClient(BASE, TOKEN);
    const controller = new AbortController();
    const pending = client.autocomplete('City Hall', undefined, controller.signal);
    controller.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(RelayUnavailableError);
    expect((err as Error).name).toBe('AbortError');

    const already = new AbortController();
    already.abort();
    fetchMock.mockClear();
    const err2 = await client.search('City Hall', undefined, already.signal).catch((e) => e);
    expect((err2 as Error).name).toBe('AbortError');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('getRelayClient', () => {
  it('builds one client from expo-constants extra', async () => {
    const fetchMock2 = jest.fn<(...args: FetchArgs) => Promise<Response>>();
    fetchMock2.mockImplementation(async () => jsonResponse(PELIAS_OK));
    global.fetch = fetchMock2 as unknown as typeof fetch;
    try {
      const a = getRelayClient();
      expect(getRelayClient()).toBe(a);
      await a.search('City Hall');
      const [url, init] = fetchMock2.mock.calls[0]!;
      expect(url).toBe('https://relay.test/v1/search?text=City%20Hall');
      expect(new Headers(init?.headers).get('X-Sightroute-Client')).toBe('tok');
    } finally {
      global.fetch = realFetch;
    }
  });
});
