import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { encodePolyline } from '@sightroute/core';
import { createRelayClient, RelayUnavailableError } from '../src/api/relay';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

type FetchArgs = [input: string, init?: RequestInit];

const BASE = 'https://relay.example';
const TOKEN = 'secret-token';
const realFetch = global.fetch;
let fetchMock: jest.Mock<(...args: FetchArgs) => Promise<Response>>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function lastCall(): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error('fetch was not called');
  return { url: call[0], init: call[1] ?? {} };
}

const FEATURES = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.41, 37.76] },
      properties: {
        gid: 'g1',
        name: "Rosa's Tacos",
        label: "Rosa's Tacos, SF",
        category: ['catering.fast_food'],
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

describe('placesByName', () => {
  it('sends the text and the point rounded to 2 decimals, and nothing else', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(FEATURES));
    const client = createRelayClient(BASE, TOKEN);
    const places = await client.placesByName("  Rosa's Tacos ", {
      lat: 37.774929,
      lon: -122.419416,
    });
    expect(places.map((p) => [p.name, p.category])).toEqual([
      ["Rosa's Tacos", 'catering.fast_food'],
    ]);
    const { url, init } = lastCall();
    expect(url).toBe(
      "https://relay.example/v1/placename?text=Rosa's%20Tacos&lat=37.77&lon=-122.42",
    );
    expect(init.method).toBe('GET');
  });

  it('asks in Spanish only when the app is in Spanish', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(FEATURES));
    await createRelayClient(BASE, TOKEN, () => 'es').placesByName('cafe', { lat: 1, lon: 2 });
    expect(lastCall().url).toBe('https://relay.example/v1/placename?text=cafe&lat=1&lon=2&lang=es');
  });

  it('sends nothing without a point or text', async () => {
    const client = createRelayClient(BASE, TOKEN);
    expect(await client.placesByName('cafe', { lat: Number.NaN, lon: 0 })).toEqual([]);
    expect(await client.placesByName('   ', { lat: 1, lon: 2 })).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('finds nothing, rather than failing, on a rejection or a relay too old to know the path', async () => {
    const client = createRelayClient(BASE, TOKEN);
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'upstream_rejected' }, 400));
    expect(await client.placesByName('cafe', { lat: 1, lon: 2 })).toEqual([]);
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'not_found' }, 404));
    expect(await client.placesByName('cafe', { lat: 1, lon: 2 })).toEqual([]);
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'rate_limited' }, 429));
    await expect(client.placesByName('cafe', { lat: 1, lon: 2 })).rejects.toBeInstanceOf(
      RelayUnavailableError,
    );
  });
});

describe('speedLimit', () => {
  const TRACE = [
    { lat: 38.5000041, lon: -121.5000041, bearing: 359.7, t: 0 },
    { lat: 38.502, lon: -121.5, bearing: 2.2, t: 8.25 },
  ];
  const SHAPE = [
    { lat: 38.504, lon: -121.5 },
    { lat: 38.506, lon: -121.5 },
  ];

  it('posts the points rounded to 5 decimals, whole-degree bearings and relative times', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({
        speed_limit: 70,
        unit: 'mph',
        road_class: 'motorway',
        shape: encodePolyline(SHAPE, 6),
      }),
    );
    const client = createRelayClient(BASE, TOKEN);
    const answer = await client.speedLimit(TRACE);
    const { url, init } = lastCall();
    expect(url).toBe('https://relay.example/v1/speedlimit');
    expect(init.method).toBe('POST');
    expect([...new Headers(init.headers).keys()].sort()).toEqual([
      'accept',
      'content-type',
      'x-sightroute-client',
    ]);
    expect(JSON.parse(String(init.body))).toEqual({
      points: [
        { lat: 38.5, lon: -121.5, bearing: 0, t: 0 },
        { lat: 38.502, lon: -121.5, bearing: 2, t: 8.3 },
      ],
    });
    expect(answer).toEqual({
      limit: { value: 70, unit: 'mph' },
      roadClass: 'motorway',
      shape: SHAPE,
    });
  });

  it('reads an unknown limit with a road, and no match at all', async () => {
    const client = createRelayClient(BASE, TOKEN);
    fetchMock.mockImplementation(async () =>
      jsonResponse({ speed_limit: null, unit: 'mph', shape: encodePolyline(SHAPE, 6) }),
    );
    expect(await client.speedLimit(TRACE)).toEqual({ limit: null, shape: SHAPE });
    fetchMock.mockImplementation(async () => jsonResponse({ speed_limit: null, unit: 'mph' }));
    expect(await client.speedLimit(TRACE)).toEqual({ limit: null, shape: null });
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'upstream_rejected' }, 400));
    expect(await client.speedLimit(TRACE)).toEqual({ limit: null, shape: null });
  });

  it('fails with the status on 429, an old relay or a broken answer', async () => {
    const client = createRelayClient(BASE, TOKEN);
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'rate_limited' }, 429));
    await expect(client.speedLimit(TRACE)).rejects.toMatchObject({ status: 429 });
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'not_found' }, 404));
    await expect(client.speedLimit(TRACE)).rejects.toMatchObject({ status: 404 });
    fetchMock.mockImplementation(async () => jsonResponse({ speed_limit: 'fast' }));
    await expect(client.speedLimit(TRACE)).rejects.toBeInstanceOf(RelayUnavailableError);
  });
});
