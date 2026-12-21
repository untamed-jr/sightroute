/**
 * `GET /v1/business`: businesses by name from the Overture index in R2, with TomTom as a fallback
 * only when the app allows it and the index found too little. Without the `PLACES` binding the
 * relay must behave exactly as before the endpoint existed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePeliasFeatures } from '../../../packages/core/src/index';
import worker, { type Env } from '../src/index';
import { cellId } from '../src/placesFormat';
import { clearIndexCache, type IndexBucket } from '../src/placesIndex';
import {
  resetTomtomState,
  takeTomtom,
  TOMTOM_DAILY_CAP,
  TOMTOM_LIMIT,
  TOMTOM_PER_SECOND,
  TOMTOM_RADIUS_METERS,
} from '../src/tomtom';
import { cellFile, FakeBucket, place } from './placesFixtures';

const TOKEN = 'test-app-token';
const TOMTOM_KEY = 'secret-tomtom-key';
const ORIGIN = 'https://relay.example';
const UUID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const HERE = { lat: 39.745123, lon: -75.548765 };

// The real binding must fit the interface the reader uses.
const _r2Fits: IndexBucket = null as unknown as R2Bucket;
void _r2Fits;

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: 'https://api.geoapify.com',
    UPSTREAM_API_KEY: 'secret-geoapify-key',
    APP_TOKEN: TOKEN,
    RL: { limit: async () => ({ success: true }) },
    ...overrides,
  } as Env;
}

function req(path: string, token: string | null = TOKEN): Request {
  const headers = new Headers();
  if (token !== null) headers.set('X-Sightroute-Client', token);
  return new Request(`${ORIGIN}${path}`, { headers });
}

function tomtomAnswer(results: unknown[]): Response {
  return new Response(JSON.stringify({ summary: {}, results }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function tomtomPoi(id: string, name: string, lat: number, lon: number, country = 'US'): unknown {
  return {
    type: 'POI',
    id,
    poi: { name, phone: '+1 302-555-0100', categories: ['restaurant'], url: 'example.com' },
    address: { freeformAddress: '5 Market St, Wilmington, DE 19801', countryCode: country },
    position: { lat, lon },
  };
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;
let fetchMock: FetchMock;
let bucket: FakeBucket;

function calledUrl(i = 0): URL {
  const call = fetchMock.mock.calls[i];
  if (!call) throw new Error(`fetch was not called ${i + 1} time(s)`);
  const [input] = call;
  return new URL(input instanceof Request ? input.url : String(input));
}

async function names(res: Response): Promise<string[]> {
  const body = (await res.json()) as { features: { properties: { name: string } }[] };
  return body.features.map((f) => f.properties.name);
}

beforeEach(async () => {
  clearIndexCache();
  resetTomtomState();
  bucket = new FakeBucket();
  bucket.put(
    `v1/${cellId(HERE.lat, HERE.lon)}.srp`,
    await cellFile([
      { ...place(UUID, "Joe's Pizza & Pasta", 39.746, -75.549, 0.95), phone: '+13025550199' },
      place('b', 'Rosa Tacos', 39.75, -75.55),
      place('c', 'Rosa Tacos Express', 39.76, -75.56),
      place('d', 'Rosa Tacos Grill', 39.73, -75.53),
    ]),
  );
  fetchMock = vi.fn<typeof fetch>(async () => tomtomAnswer([]));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('without the PLACES binding', () => {
  it('does not exist: the same 404 as any unknown path, before the token check', async () => {
    for (const token of [TOKEN, null]) {
      const res = await worker.fetch(
        req('/v1/business?text=pizza&lat=39.74&lon=-75.55&fallback=1', token),
        makeEnv({ TOMTOM_API_KEY: TOMTOM_KEY }),
      );
      const unknown = await worker.fetch(req('/v1/nothing', token), makeEnv());
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual(await unknown.json());
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('business search from the index', () => {
  it('answers Pelias-like features with source, address and category, asking no one', async () => {
    const res = await worker.fetch(
      req(`/v1/business?text=joes%20pizza&lat=${HERE.lat}&lon=${HERE.lon}`),
      makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-sightroute-cache')).toBeNull();
    const body = (await res.json()) as { features: { properties: Record<string, unknown> }[] };
    expect(body.features[0]!.properties).toEqual({
      gid: `overture:${UUID}`,
      source: 'overture',
      layer: 'venue',
      name: "Joe's Pizza & Pasta",
      label: "Joe's Pizza & Pasta, 1 Main St, Wilmington, DE 19801",
      address: '1 Main St, Wilmington, DE 19801',
      category: ['restaurant'],
      phone: '+13025550199',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    const [parsed] = parsePeliasFeatures(body);
    expect(parsed).toMatchObject({ name: "Joe's Pizza & Pasta", lat: 39.746, lon: -75.549 });
  });

  it('reads the index at PLACES_PREFIX when set', async () => {
    const other = new FakeBucket();
    other.put(
      `2027-01/${cellId(HERE.lat, HERE.lon)}.srp`,
      await cellFile([place('z', 'Zed Diner', 39.745, -75.548)]),
    );
    const res = await worker.fetch(
      req(`/v1/business?text=zed&lat=${HERE.lat}&lon=${HERE.lon}`),
      makeEnv({ PLACES: other, PLACES_PREFIX: '2027-01/' }),
    );
    expect(await names(res)).toEqual(['Zed Diner']);
  });

  it('checks input like place-name search', async () => {
    const env = makeEnv({ PLACES: bucket });
    expect((await worker.fetch(req('/v1/business?lat=39.7&lon=-75.5'), env)).status).toBe(400);
    expect((await worker.fetch(req('/v1/business?text=pizza'), env)).status).toBe(400);
    expect((await worker.fetch(req('/v1/business?text=pizza&lat=99&lon=0'), env)).status).toBe(400);
    expect((await worker.fetch(req('/v1/business?text=pizza&lat=1&lon=1', 'x'), env)).status).toBe(
      401,
    );
  });

  it('is rate limited like every other search', async () => {
    const res = await worker.fetch(
      req(`/v1/business?text=pizza&lat=${HERE.lat}&lon=${HERE.lon}`),
      makeEnv({ PLACES: bucket, RL: { limit: async () => ({ success: false }) } }),
    );
    expect(res.status).toBe(429);
  });

  it('answers 502 when the index cannot be read and no fallback was allowed', async () => {
    const broken: IndexBucket = {
      get: async () => {
        throw new Error('R2 down');
      },
    };
    const res = await worker.fetch(
      req(`/v1/business?text=pizza&lat=${HERE.lat}&lon=${HERE.lon}`),
      makeEnv({ PLACES: broken, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    expect(res.status).toBe(502);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('TomTom fallback', () => {
  const thin = `/v1/business?text=wawa&lat=${HERE.lat}&lon=${HERE.lon}&fallback=1`;

  it('is never asked without fallback=1, however thin the answer', async () => {
    const res = await worker.fetch(
      req(`/v1/business?text=wawa&lat=${HERE.lat}&lon=${HERE.lon}`),
      makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    expect(await names(res)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not asked when the index already has the place', async () => {
    const res = await worker.fetch(
      req(`/v1/business?text=rosa%20tacos&lat=${HERE.lat}&lon=${HERE.lon}&fallback=1`),
      makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    expect((await names(res))[0]).toBe('Rosa Tacos');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not asked without its key', async () => {
    const res = await worker.fetch(req(thin), makeEnv({ PLACES: bucket }));
    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gets only the text, the rounded point, US and the language', async () => {
    await worker.fetch(
      req(`${thin}&lang=es&apiKey=x&radius=1`),
      makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    const url = calledUrl();
    expect(url.origin + url.pathname).toBe('https://api.tomtom.com/search/2/poiSearch/wawa.json');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      key: TOMTOM_KEY,
      countrySet: 'US',
      lat: '39.75',
      lon: '-75.55',
      radius: String(TOMTOM_RADIUS_METERS),
      limit: String(TOMTOM_LIMIT),
      language: 'es-ES',
    });
    const [, init] = fetchMock.mock.calls[0]!;
    const headers = new Headers(init?.headers);
    expect([...headers.keys()]).toEqual(['accept']);
  });

  it('adds TomTom places marked as such, US only', async () => {
    fetchMock.mockResolvedValueOnce(
      tomtomAnswer([
        tomtomPoi('tt-1', 'Wawa', 39.744, -75.547),
        tomtomPoi('tt-2', 'Wawa', 45.5, -73.6, 'CA'),
      ]),
    );
    const res = await worker.fetch(
      req(thin),
      makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    const body = (await res.json()) as { features: { properties: Record<string, unknown> }[] };
    const props = body.features.map((f) => f.properties);
    expect(props.find((p) => p.gid === 'tomtom:tt-1')).toEqual({
      gid: 'tomtom:tt-1',
      source: 'tomtom',
      layer: 'venue',
      name: 'Wawa',
      label: 'Wawa, 5 Market St, Wilmington, DE 19801',
      address: '5 Market St, Wilmington, DE 19801',
      category: ['restaurant'],
      phone: '+1 302-555-0100',
      website: 'example.com',
    });
    expect(props.some((p) => p.gid === 'tomtom:tt-2')).toBe(false);
  });

  it('drops a TomTom place already in the index', async () => {
    fetchMock.mockResolvedValueOnce(
      tomtomAnswer([tomtomPoi('tt-3', 'Rosa Tacos', 39.7501, -75.55)]),
    );
    const res = await worker.fetch(
      req(`/v1/business?text=tacos&lat=${HERE.lat}&lon=${HERE.lon}&fallback=1`),
      makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    const sources = ((await res.json()) as { features: { properties: { source: string } }[] })
      .features;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sources.every((f) => f.properties.source === 'overture')).toBe(true);
  });

  it('answers from TomTom alone when the index cannot be read', async () => {
    fetchMock.mockResolvedValueOnce(tomtomAnswer([tomtomPoi('tt-1', 'Wawa', 39.744, -75.547)]));
    const broken: IndexBucket = {
      get: async () => {
        throw new Error('R2 down');
      },
    };
    const res = await worker.fetch(
      req(thin),
      makeEnv({ PLACES: broken, TOMTOM_API_KEY: TOMTOM_KEY }),
    );
    expect(await names(res)).toEqual(['Wawa']);
  });

  it('rests until midnight UTC after a 403, and keeps answering from the index', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":"over quota"}', { status: 403 }));
    const env = makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY });
    expect((await worker.fetch(req(thin), env)).status).toBe(200);
    expect((await worker.fetch(req(thin), env)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never stores an answer: the same query asks TomTom again', async () => {
    const env = makeEnv({ PLACES: bucket, TOMTOM_API_KEY: TOMTOM_KEY });
    fetchMock.mockImplementation(async () =>
      tomtomAnswer([tomtomPoi('tt-1', 'Wawa', 39.744, -75.547)]),
    );
    await worker.fetch(req(thin), env);
    await worker.fetch(req(thin), env);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('TomTom limits', () => {
  it(`allows ${TOMTOM_PER_SECOND} a second`, () => {
    const t = Date.UTC(2027, 0, 1, 12);
    for (let i = 0; i < TOMTOM_PER_SECOND; i++) expect(takeTomtom(t)).toBe(true);
    expect(takeTomtom(t)).toBe(false);
    expect(takeTomtom(t + 1_000)).toBe(true);
  });

  it(`allows ${TOMTOM_DAILY_CAP} a UTC day, then none until the next`, () => {
    let t = Date.UTC(2027, 0, 1, 0, 0, 1);
    for (let i = 0; i < TOMTOM_DAILY_CAP; i++) {
      expect(takeTomtom(t)).toBe(true);
      t += 1_000;
    }
    expect(takeTomtom(t)).toBe(false);
    expect(takeTomtom(Date.UTC(2027, 0, 2, 0, 0, 1))).toBe(true);
  });
});
