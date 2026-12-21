/**
 * Speed-limit packs served from R2 (`/v1/packs/...`): the manifest and one pack per state, gzip
 * when the phone accepts it. Without the PACKS binding every pack route is a 404, which the app
 * takes as "no packs" and keeps using the live lookup.
 */

import { describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { PACK_STATES } from '../src/packs';
import { US_STATES } from '../../../tools/speed-limits/src/states';

const TOKEN = 'test-app-token';
const ORIGIN = 'https://relay.example';

interface StoredObject {
  bytes: Uint8Array;
  etag: string;
}

function fakeBucket(objects: Record<string, StoredObject>) {
  const get = vi.fn(async (key: string) => {
    const o = objects[key];
    if (!o) return null;
    return {
      key,
      size: o.bytes.length,
      httpEtag: `"${o.etag}"`,
      body: new Response(o.bytes.slice().buffer).body,
    };
  });
  return { get };
}

function makeEnv(packs?: ReturnType<typeof fakeBucket>, limited = false): Env {
  return {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: 'https://api.geoapify.com',
    UPSTREAM_API_KEY: 'k',
    APP_TOKEN: TOKEN,
    RL: { limit: vi.fn(async () => ({ success: !limited })) },
    RL_COSTLY: { limit: async () => ({ success: true }) },
    ...(packs ? { PACKS: packs as unknown as R2Bucket } : {}),
  } as unknown as Env;
}

function get(path: string, headers: Record<string, string> = {}, token: string | null = TOKEN) {
  const h = new Headers(headers);
  if (token !== null) h.set('X-Sightroute-Client', token);
  return new Request(`${ORIGIN}${path}`, { headers: h });
}

const RAW = new Uint8Array([0x53, 0x52, 0x53, 0x4c, 1, 2, 3]);
const GZ = new Uint8Array([0x1f, 0x8b, 9, 9]);
const MANIFEST = new TextEncoder().encode('{"manifestVersion":1,"states":[]}');

function fullBucket() {
  return fakeBucket({
    'v1/manifest.json': { bytes: MANIFEST, etag: 'm1' },
    'v1/delaware.srsl': { bytes: RAW, etag: 'r1' },
    'v1/delaware.srsl.gz': { bytes: GZ, etag: 'g1' },
  });
}

describe('pack routes', () => {
  it('lists the same 50 states and DC as the pack builder', () => {
    expect([...PACK_STATES].sort()).toEqual(US_STATES.map((s) => s.slug).sort());
  });

  it('answer 404 without the PACKS binding, so the app falls back to live', async () => {
    for (const path of ['/v1/packs/manifest.json', '/v1/packs/delaware.srsl']) {
      const res = await worker.fetch(get(path), makeEnv());
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
  });

  it('need the app token and count toward the rate limit', async () => {
    const bucket = fullBucket();
    expect(
      (await worker.fetch(get('/v1/packs/manifest.json', {}, null), makeEnv(bucket))).status,
    ).toBe(401);
    const limited = await worker.fetch(get('/v1/packs/delaware.srsl'), makeEnv(bucket, true));
    expect(limited.status).toBe(429);
    expect(bucket.get).not.toHaveBeenCalled();
  });

  it('serve the manifest as JSON, revalidated daily at most', async () => {
    const res = await worker.fetch(get('/v1/packs/manifest.json'), makeEnv(fullBucket()));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(res.headers.get('etag')).toBe('"m1"');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(MANIFEST);
  });

  it('serve the gzip object with Content-Encoding: gzip when the phone accepts gzip', async () => {
    const bucket = fullBucket();
    const res = await worker.fetch(
      get('/v1/packs/delaware.srsl', { 'accept-encoding': 'gzip, deflate, br' }),
      makeEnv(bucket),
    );
    expect(res.status).toBe(200);
    expect(bucket.get).toHaveBeenCalledWith('v1/delaware.srsl.gz');
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-length')).toBe(String(GZ.length));
    expect(res.headers.get('etag')).toBe('"g1"');
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400');
  });

  it('serve the raw pack without gzip, or when asked for identity', async () => {
    for (const [path, headers] of [
      ['/v1/packs/delaware.srsl', {}],
      ['/v1/packs/delaware.srsl', { 'accept-encoding': 'br, gzip;q=0' }],
      ['/v1/packs/delaware.srsl?encoding=identity', { 'accept-encoding': 'gzip' }],
    ] as const) {
      const bucket = fullBucket();
      const res = await worker.fetch(get(path, headers), makeEnv(bucket));
      expect(res.status).toBe(200);
      expect(bucket.get).toHaveBeenCalledWith('v1/delaware.srsl');
      expect(res.headers.get('content-encoding')).toBeNull();
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(RAW);
    }
  });

  it('refuse anything that is not a known state before touching R2', async () => {
    const bucket = fullBucket();
    for (const path of [
      '/v1/packs/atlantis.srsl',
      '/v1/packs/..%2Fsecret.srsl',
      '/v1/packs/Delaware.srsl',
      '/v1/packs/delaware.srsl.gz',
      '/v1/packs/delaware',
      '/v1/packs/',
      '/v1/packs/a/delaware.srsl',
    ]) {
      expect((await worker.fetch(get(path), makeEnv(bucket))).status).toBe(404);
    }
    expect(bucket.get).not.toHaveBeenCalled();
  });

  it('answer 404 when the object is not uploaded yet', async () => {
    const res = await worker.fetch(get('/v1/packs/texas.srsl'), makeEnv(fullBucket()));
    expect(res.status).toBe(404);
  });

  it('answer 503 when R2 fails, and 405 to other methods', async () => {
    const broken = { get: vi.fn(async () => Promise.reject(new Error('r2 down'))) };
    expect((await worker.fetch(get('/v1/packs/delaware.srsl'), makeEnv(broken))).status).toBe(503);
    const post = new Request(`${ORIGIN}/v1/packs/delaware.srsl`, {
      method: 'POST',
      headers: { 'X-Sightroute-Client': TOKEN },
    });
    const res = await worker.fetch(post, makeEnv(fullBucket()));
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET');
  });

  it('never set cookies or pass anything about the caller to R2', async () => {
    const bucket = fullBucket();
    const res = await worker.fetch(
      get('/v1/packs/delaware.srsl', { 'cf-connecting-ip': '203.0.113.7', cookie: 'a=b' }),
      makeEnv(bucket),
    );
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(bucket.get.mock.calls).toEqual([['v1/delaware.srsl']]);
  });
});
