import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Language } from '../src/i18n/language';
import { createRelayClient } from '../src/api/relay';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

const BASE = 'https://relay.example';
const realFetch = global.fetch;
let fetchMock: jest.Mock<(input: string, init?: RequestInit) => Promise<Response>>;

const PELIAS = { type: 'FeatureCollection', features: [] };
const VALHALLA = {
  trip: {
    status: 0,
    summary: { length: 1, time: 120 },
    legs: [
      {
        shape: '_p~iF~ps|U_ulLnnqC',
        maneuvers: [
          {
            type: 1,
            instruction: 'Conduce hacia el norte.',
            begin_shape_index: 0,
            end_shape_index: 1,
            length: 1,
            time: 120,
          },
          {
            type: 4,
            instruction: 'Has llegado.',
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

beforeEach(() => {
  fetchMock = jest.fn(async (input: string) => {
    const ok = input.includes('/route') ? VALHALLA : PELIAS;
    return new Response(JSON.stringify(ok), { status: 200 });
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});

const urls = () => fetchMock.mock.calls.map((c) => c[0]);
const routeBody = () =>
  JSON.parse(String(fetchMock.mock.calls.find((c) => c[0].endsWith('/v1/route'))?.[1]?.body)) as {
    language: string;
    directions_options: { language: string };
  };

async function useEverything(language?: () => Language) {
  const client = language ? createRelayClient(BASE, 't', language) : createRelayClient(BASE, 't');
  const here = { lat: 37.774929, lon: -122.419416 };
  await client.route({ origin: here, destination: { lat: 37.8, lon: -122.4 } });
  await client.autocomplete('cafe', here);
  await client.search('cafe');
  await client.reverse(here);
  await client.places('gas', here);
}

describe('the relay client and the language', () => {
  it('sends English exactly as 0.3.0 did: en-US, and no lang parameter anywhere', async () => {
    await useEverything();
    expect(routeBody().language).toBe('en-US');
    expect(routeBody().directions_options.language).toBe('en-US');
    expect(urls().filter((u) => !u.endsWith('/v1/route'))).toEqual([
      `${BASE}/v1/autocomplete?text=cafe&lat=37.77&lon=-122.42`,
      `${BASE}/v1/search?text=cafe`,
      `${BASE}/v1/reverse?lat=37.7749&lon=-122.4194`,
      `${BASE}/v1/places?category=gas&lat=37.77&lon=-122.42`,
    ]);
  });

  it('is the same for an explicit English', async () => {
    await useEverything(() => 'en');
    expect(routeBody().language).toBe('en-US');
    expect(urls().some((u) => u.includes('lang='))).toBe(false);
  });

  it('asks for Spanish turn instructions with es-US, and lang=es on search, reverse and places', async () => {
    await useEverything(() => 'es');
    expect(routeBody().language).toBe('es-US');
    expect(routeBody().directions_options.language).toBe('es-US');
    expect(urls().filter((u) => !u.endsWith('/v1/route'))).toEqual([
      `${BASE}/v1/autocomplete?text=cafe&lat=37.77&lon=-122.42&lang=es`,
      `${BASE}/v1/search?text=cafe&lang=es`,
      `${BASE}/v1/reverse?lat=37.7749&lon=-122.4194&lang=es`,
      `${BASE}/v1/places?category=gas&lat=37.77&lon=-122.42&lang=es`,
    ]);
  });

  it('reads the language for each request, so a change applies to the next one', async () => {
    let language: Language = 'en';
    const client = createRelayClient(BASE, 't', () => language);
    await client.search('cafe');
    language = 'es';
    await client.search('cafe');
    expect(urls()).toEqual([`${BASE}/v1/search?text=cafe`, `${BASE}/v1/search?text=cafe&lang=es`]);
  });
});
