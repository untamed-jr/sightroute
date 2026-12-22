/**
 * `GET /v1/business`: businesses by name from the Overture index in R2, and from
 * nothing else. Without the `PLACES` binding the
 * relay must behave exactly as before the endpoint existed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePeliasFeatures } from '../../../packages/core/src/index';
import worker, { type Env } from '../src/index';
import { cellId } from '../src/placesFormat';
import {
  clearIndexCache,
  MAX_CELLS_PER_QUERY,
  searchIndex,
  type IndexBucket,
} from '../src/placesIndex';
import { cellFile, FakeBucket, place } from './placesFixtures';

const TOKEN = 'test-app-token';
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
    RL_COSTLY: { limit: async () => ({ success: true }) },
    ...overrides,
  } as Env;
}

function req(path: string, token: string | null = TOKEN): Request {
  const headers = new Headers();
  if (token !== null) headers.set('X-Sightroute-Client', token);
  return new Request(`${ORIGIN}${path}`, { headers });
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;
let fetchMock: FetchMock;
let bucket: FakeBucket;

async function names(res: Response): Promise<string[]> {
  const body = (await res.json()) as { features: { properties: { name: string } }[] };
  return body.features.map((f) => f.properties.name);
}

beforeEach(async () => {
  clearIndexCache();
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
  fetchMock = vi.fn<typeof fetch>();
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
        makeEnv(),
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
      makeEnv({ PLACES: bucket }),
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
    // Outside the US: London, and near the North Pole.
    for (const point of ['lat=51.5&lon=-0.12', 'lat=89.99&lon=10']) {
      const res = await worker.fetch(req(`/v1/business?text=pizza&${point}&fallback=1`), env);
      expect(res.status, point).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_coordinates' });
    }
    expect(bucket.reads).toHaveLength(0);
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

  it('answers 502 when the index cannot be read, with or without fallback=1', async () => {
    const broken: IndexBucket = {
      get: async () => {
        throw new Error('R2 down');
      },
    };
    for (const extra of ['', '&fallback=1']) {
      const res = await worker.fetch(
        req(`/v1/business?text=pizza&lat=${HERE.lat}&lon=${HERE.lon}${extra}`),
        makeEnv({ PLACES: broken }),
      );
      expect(res.status).toBe(502);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('requests from app builds up to 7', () => {
  // Those builds ask again with `fallback=1` when the index finds fewer than 3 businesses. The
  // parameter no longer does anything, but it must stay accepted.
  const failing = { limit: async () => Promise.reject(new Error('limiter down')) };

  it.each([
    ['many matches', 'rosa%20tacos', ['Rosa Tacos', 'Rosa Tacos Express', 'Rosa Tacos Grill']],
    ['one match', 'joes', ["Joe's Pizza & Pasta"]],
    ['no match', 'wawa', []],
  ])('answers fallback=1 like the same request without it: %s', async (_, text, expected) => {
    const path = `/v1/business?text=${text}&lat=39.75&lon=-75.55`;
    const env = makeEnv({ PLACES: bucket });
    const plain = await worker.fetch(req(path), env);
    const old = await worker.fetch(req(`${path}&fallback=1`), env);
    const oldSpanish = await worker.fetch(req(`${path}&fallback=1&lang=es`), env);
    expect(old.status).toBe(200);
    expect(oldSpanish.status).toBe(200);
    const body = (await old.json()) as { type: string; features: unknown[] };
    expect(body).toEqual(await plain.json());
    expect(body).toEqual(await oldSpanish.json());
    expect(body.type).toBe('FeatureCollection');
    // What the app reads from it.
    const places = parsePeliasFeatures(body);
    expect(places.map((p) => p.name).sort()).toEqual([...expected].sort());
    expect(places.every((p) => p.source === 'overture' && p.id && p.label && p.address)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not count fallback=1 against the costly limit, whatever state that is in', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    for (const RL_COSTLY of [{ limit }, failing, undefined]) {
      const res = await worker.fetch(
        req(`/v1/business?text=wawa&lat=${HERE.lat}&lon=${HERE.lon}&fallback=1`),
        makeEnv({ PLACES: bucket, RL_COSTLY: RL_COSTLY as unknown as RateLimit }),
      );
      expect(res.status).toBe(200);
    }
    expect(limit).not.toHaveBeenCalled();
  });
});

describe('index cells per query', () => {
  it(`reads at most ${MAX_CELLS_PER_QUERY} cells, nearest first, even near the pole`, async () => {
    await searchIndex(bucket, 'v1/', 'pizza', 89.99, 10);
    const cells = new Set(bucket.reads.map((r) => r.key));
    expect(cells.size).toBeGreaterThan(0);
    expect(cells.size).toBeLessThanOrEqual(MAX_CELLS_PER_QUERY);
    expect(cells).toContain(`v1/${cellId(89.99, 10)}.srp`);
  });
});
