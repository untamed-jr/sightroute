import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import { PackBuilder } from '../../../tools/speed-limits/src/encode';
import { roadClassCode } from '../../../tools/speed-limits/src/format';
import {
  AUTO_CHECK_INTERVAL_MS,
  createPackManager,
  FAILED_RETRY_MS,
  MANIFEST_MAX_AGE_MS,
  MANIFEST_RETRY_MS,
  MAX_OPEN_PACKS,
  NO_PACKS_RETRY_MS,
  type Connection,
  type PackFileSystem,
} from '../src/speedLimits/packManager';
import type { PackStoreState } from '../src/speedLimits/packStore';

const RELAY = 'https://relay.example';

function packOf(lon: number, lat: number, limit = 45): Uint8Array {
  const b = new PackBuilder();
  b.add({
    coords: [
      [lon, lat],
      [lon + 0.01, lat],
    ],
    classCode: roadClassCode('primary'),
    forward: limit,
    backward: limit,
    oneway: false,
    unitAssumed: false,
  });
  return b.build().bytes;
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

interface State {
  id: string;
  code: string;
  name: string;
  bbox: [number, number, number, number];
  bytes: Uint8Array;
}

const DE: State = {
  id: 'delaware',
  code: 'DE',
  name: 'Delaware',
  bbox: [-75.8, 38.45, -75.05, 39.85],
  bytes: packOf(-75.6, 39.71),
};
const PA: State = {
  id: 'pennsylvania',
  code: 'PA',
  name: 'Pennsylvania',
  bbox: [-80.52, 39.72, -74.69, 42.27],
  bytes: packOf(-75.2, 40.0, 35),
};
const TX: State = {
  id: 'texas',
  code: 'TX',
  name: 'Texas',
  bbox: [-106.65, 25.84, -93.51, 36.5],
  bytes: packOf(-97.74, 30.27, 65),
};

function manifestOf(states: State[], version = '2026-12-03') {
  return {
    manifestVersion: 1,
    generatedAt: `${version}T06:00:00Z`,
    states: states.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      version,
      format: 1,
      bytes: s.bytes.length,
      gzipBytes: gzipSync(s.bytes).length,
      sha256: sha(s.bytes),
      bbox: s.bbox,
    })),
  };
}

function setup(
  opts: { manifest?: unknown | 'none'; connection?: Connection; ready?: Promise<void> } = {},
) {
  let now = 1_000_000_000_000;
  const files = new Map<string, Uint8Array>();
  /** What the relay serves, by URL. */
  const served = new Map<string, Uint8Array>();
  for (const s of [DE, PA, TX]) served.set(`${RELAY}/v1/packs/${s.id}.srsl`, s.bytes);
  let manifest: unknown = opts.manifest ?? manifestOf([DE, PA, TX]);
  let connection: Connection = opts.connection ?? 'unmetered';
  const settings = { auto: true, wifiOnly: true };
  const downloads: Array<{ url: string; headers: Record<string, string> }> = [];
  let manifestError: Error | null = null;
  const fetchManifest = jest.fn(async (_url: string, _h: Record<string, string>) => {
    if (manifestError) throw manifestError;
    return manifest;
  });

  const fs: PackFileSystem = {
    async download(url, headers, name) {
      downloads.push({ url, headers });
      const body = served.get(url);
      if (!body) throw new Error('UnableToDownload: 404');
      files.set(name, body);
    },
    async sha256(name) {
      return sha(files.get(name)!);
    },
    async read(name) {
      const b = files.get(name);
      if (!b) throw new Error(`ENOENT ${name}`);
      return b;
    },
    async replace(from, to) {
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    remove(name) {
      files.delete(name);
    },
    exists: (name) => files.has(name),
  };

  let state: PackStoreState = {
    installed: {},
    manifest: null,
    manifestCheckedAt: 0,
    jobs: {},
    failed: {},
    unavailable: false,
  };
  const store = {
    getState: () => state,
    setState: (partial: Partial<PackStoreState>) => {
      state = { ...state, ...partial };
    },
  };
  const manager = createPackManager({
    fs,
    relay: () => ({ url: RELAY, token: 'tok' }),
    fetchManifest,
    connection: async () => connection,
    settings: () => settings,
    store,
    ready: () => opts.ready ?? Promise.resolve(),
    now: () => now,
  });
  return {
    manager,
    files,
    served,
    downloads,
    settings,
    fetchManifest,
    store,
    tick: (ms: number) => (now += ms),
    setConnection: (c: Connection) => (connection = c),
    setManifest: (m: unknown) => (manifest = m),
    failManifest: (e: Error | null) => (manifestError = e),
  };
}

/** Lets pending file reads settle. */
async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('pack manager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('downloads the pack of the state you are in, verifies it and stores it', async () => {
    const s = setup();
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 }); // Austin
    expect(s.downloads.map((d) => d.url)).toEqual([`${RELAY}/v1/packs/texas.srsl`]);
    expect(s.downloads[0]!.headers).toEqual({ 'X-Sightroute-Client': 'tok' });
    expect([...s.files.keys()]).toEqual(['texas.srsl']);
    expect(s.store.getState().installed.texas).toMatchObject({
      id: 'texas',
      name: 'Texas',
      bytes: TX.bytes.length,
      sha256: sha(TX.bytes),
    });
    expect(s.store.getState().jobs).toEqual({});
  });

  it('also downloads a neighbouring state within 30 km of its box', async () => {
    const s = setup();
    // Wilmington, DE: about 13 km from Pennsylvania's box.
    await s.manager.noteLocation({ lat: 39.6, lon: -75.55 });
    expect(s.downloads.map((d) => d.url).sort()).toEqual([
      `${RELAY}/v1/packs/delaware.srsl`,
      `${RELAY}/v1/packs/pennsylvania.srsl`,
    ]);
  });

  it('downloads the states a route passes through', async () => {
    const s = setup();
    await s.manager.noteRoute([
      { lat: 39.16, lon: -75.52 },
      { lat: 40.0, lon: -75.16 },
    ]);
    expect(Object.keys(s.store.getState().installed).sort()).toEqual(['delaware', 'pennsylvania']);
  });

  it('waits for Wi-Fi by default, and uses cellular when allowed', async () => {
    const s = setup({ connection: 'metered' });
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.downloads).toEqual([]);
    s.settings.wifiOnly = false;
    s.tick(AUTO_CHECK_INTERVAL_MS);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.downloads).toHaveLength(1);
  });

  it('downloads nothing on its own when auto mode is off, but still on request', async () => {
    const s = setup({ connection: 'metered' });
    s.settings.auto = false;
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    await s.manager.noteRoute([{ lat: 30.27, lon: -97.74 }]);
    expect(s.fetchManifest).not.toHaveBeenCalled();
    // A tap in Settings: Wi-Fi only doesn't apply, a connection does.
    expect(await s.manager.install('texas', { user: true })).toBe('installed');
    s.setConnection('offline');
    expect(await s.manager.install('delaware', { user: true })).toBe('skipped');
  });

  it('checks the manifest at most once a day', async () => {
    const s = setup();
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    s.tick(AUTO_CHECK_INTERVAL_MS);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.fetchManifest).toHaveBeenCalledTimes(1);
    s.tick(MANIFEST_MAX_AGE_MS);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.fetchManifest).toHaveBeenCalledTimes(2);
    expect(s.fetchManifest.mock.calls[0]![0]).toBe(`${RELAY}/v1/packs/manifest.json`);
  });

  it('is throttled: a fix every second costs one check', async () => {
    const s = setup();
    for (let i = 0; i < 60; i++) {
      s.tick(1000);
      await s.manager.noteLocation({ lat: 30.27 + i * 1e-4, lon: -97.74 });
    }
    expect(s.downloads).toHaveLength(1);
    expect(s.fetchManifest).toHaveBeenCalledTimes(1);
  });

  it('replaces a pack when the manifest has a new version, and keeps it when unchanged', async () => {
    const s = setup();
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    s.tick(MANIFEST_MAX_AGE_MS);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.downloads).toHaveLength(1);

    const TX2 = { ...TX, bytes: packOf(-97.74, 30.27, 70) };
    s.served.set(`${RELAY}/v1/packs/texas.srsl`, TX2.bytes);
    s.setManifest(manifestOf([DE, PA, TX2], '2027-01-03'));
    s.tick(MANIFEST_MAX_AGE_MS);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.downloads).toHaveLength(2);
    expect(s.files.get('texas.srsl')).toEqual(TX2.bytes);
    expect(s.store.getState().installed.texas).toMatchObject({
      version: '2027-01-03',
      sha256: sha(TX2.bytes),
    });
    expect([...s.files.keys()]).toEqual(['texas.srsl']);
  });

  it('never keeps a download that does not match the manifest, and keeps the old pack', async () => {
    const s = setup();
    await s.manager.install('texas', { user: true });
    s.served.set(`${RELAY}/v1/packs/texas.srsl`, new Uint8Array([1, 2, 3]));
    const m = manifestOf([DE, PA, { ...TX, bytes: packOf(-97.74, 30.27, 70) }], '2027-01-03');
    s.setManifest(m);
    expect(await s.manager.refreshManifest(true)).not.toBeNull();
    expect(await s.manager.install('texas', { user: true })).toBe('failed');
    expect(s.files.get('texas.srsl')).toEqual(TX.bytes);
    expect([...s.files.keys()]).toEqual(['texas.srsl']);
    expect(s.store.getState().failed).toEqual({ texas: true });
    expect(s.store.getState().installed.texas?.sha256).toBe(sha(TX.bytes));
  });

  it('asks for the raw pack when the transfer arrives still gzipped', async () => {
    const s = setup();
    s.served.set(`${RELAY}/v1/packs/texas.srsl`, gzipSync(TX.bytes));
    s.served.set(`${RELAY}/v1/packs/texas.srsl?encoding=identity`, TX.bytes);
    expect(await s.manager.install('texas', { user: true })).toBe('installed');
    expect(s.downloads.map((d) => d.url)).toEqual([
      `${RELAY}/v1/packs/texas.srsl`,
      `${RELAY}/v1/packs/texas.srsl?encoding=identity`,
    ]);
    expect(s.files.get('texas.srsl')).toEqual(TX.bytes);
  });

  it('downloads nothing and fails quietly when the relay has no packs (404)', async () => {
    const s = setup({ manifest: 'none' });
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.downloads).toEqual([]);
    expect(s.store.getState().unavailable).toBe(true);
    expect(s.manager.packsAt(30.27, -97.74)).toEqual([]);
  });

  it('finds packs published after a 404 within the hour, without waiting a day', async () => {
    const s = setup({ manifest: 'none' });
    const austin = { lat: 30.27, lon: -97.74 };
    await s.manager.noteLocation(austin);
    s.setManifest(manifestOf([DE, PA, TX]));
    s.tick(AUTO_CHECK_INTERVAL_MS);
    await s.manager.noteLocation(austin);
    expect(s.fetchManifest).toHaveBeenCalledTimes(1);
    s.tick(NO_PACKS_RETRY_MS);
    await s.manager.noteLocation(austin);
    expect(s.downloads).toHaveLength(1);
    expect(s.store.getState().unavailable).toBe(false);
  });

  it('downloads the state you are in right after Settings reads the first manifest', async () => {
    const s = setup({ manifest: 'none' });
    const austin = { lat: 30.27, lon: -97.74 };
    await s.manager.noteLocation(austin);
    s.setManifest(manifestOf([DE, PA, TX]));
    await s.manager.refreshManifest(true);
    s.tick(1000);
    await s.manager.noteLocation(austin);
    expect(s.downloads).toHaveLength(1);
  });

  it('opens installed packs near a point, asynchronously, and only a few at a time', async () => {
    const s = setup();
    await s.manager.install('texas', { user: true });
    // Not open yet: no answer this fix, the read starts.
    expect(s.manager.packsAt(30.27, -97.74)).toEqual([]);
    await flush();
    const [pack] = s.manager.packsAt(30.27, -97.74);
    expect(pack?.header.tileCount).toBe(1);
    // Far from every installed pack: nothing.
    expect(s.manager.packsAt(47.6, -122.3)).toEqual([]);
    expect(MAX_OPEN_PACKS).toBeGreaterThanOrEqual(2);
  });

  it('deletes a pack and stops using it', async () => {
    const s = setup();
    await s.manager.install('texas', { user: true });
    s.manager.packsAt(30.27, -97.74);
    await flush();
    s.manager.remove('texas');
    expect(s.files.size).toBe(0);
    expect(s.store.getState().installed).toEqual({});
    expect(s.manager.packsAt(30.27, -97.74)).toEqual([]);
  });

  it('skips a corrupt file on the phone and lets the live lookup answer', async () => {
    const s = setup();
    await s.manager.install('texas', { user: true });
    s.files.set('texas.srsl', new Uint8Array([0, 1, 2]));
    s.manager.close();
    s.manager.packsAt(30.27, -97.74);
    await flush();
    expect(s.manager.packsAt(30.27, -97.74)).toEqual([]);
  });

  it('asks for the manifest again within minutes after a failed request, not a day', async () => {
    const s = setup();
    s.failManifest(new TypeError('Network request failed'));
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.downloads).toEqual([]);
    s.failManifest(null);
    s.tick(MANIFEST_RETRY_MS - 1000);
    expect(await s.manager.refreshManifest()).toBeNull();
    expect(s.fetchManifest).toHaveBeenCalledTimes(1);
    s.tick(AUTO_CHECK_INTERVAL_MS);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.fetchManifest).toHaveBeenCalledTimes(2);
    expect(s.downloads).toHaveLength(1);
  });

  it('leaves a failing pack alone for hours in auto mode, but a tap still tries', async () => {
    const s = setup();
    s.served.delete(`${RELAY}/v1/packs/texas.srsl`);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.downloads).toHaveLength(1);
    for (let i = 0; i < 5; i++) {
      s.tick(AUTO_CHECK_INTERVAL_MS);
      await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    }
    expect(s.downloads).toHaveLength(1);
    expect(await s.manager.install('texas', { user: true })).toBe('failed');
    expect(s.downloads).toHaveLength(2);
    s.served.set(`${RELAY}/v1/packs/texas.srsl`, TX.bytes);
    s.tick(FAILED_RETRY_MS);
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(s.store.getState().installed.texas).toBeDefined();
  });

  it('reads the manifest again when a pack was republished since it was read', async () => {
    const s = setup();
    expect(await s.manager.refreshManifest(true)).not.toBeNull();
    // The monthly publish replaces the pack and the manifest; this phone still has the old list.
    const TX2 = { ...TX, bytes: packOf(-97.74, 30.27, 70) };
    s.served.set(`${RELAY}/v1/packs/texas.srsl`, TX2.bytes);
    s.setManifest(manifestOf([DE, PA, TX2], '2027-01-03'));
    expect(await s.manager.install('texas')).toBe('installed');
    expect(s.store.getState().installed.texas).toMatchObject({
      version: '2027-01-03',
      sha256: sha(TX2.bytes),
    });
    expect(s.files.get('texas.srsl')).toEqual(TX2.bytes);
  });

  it('waits for the stored list of packs before deciding what to download', async () => {
    let release!: () => void;
    const ready = new Promise<void>((r) => (release = r));
    const s = setup({ ready });
    const pending = s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    await flush();
    expect(s.fetchManifest).not.toHaveBeenCalled();
    // Hydration brings back Texas, already on the phone.
    s.files.set('texas.srsl', TX.bytes);
    s.store.setState({
      installed: {
        texas: {
          id: 'texas',
          code: 'TX',
          name: 'Texas',
          version: '2026-12-03',
          sha256: sha(TX.bytes),
          bytes: TX.bytes.length,
          bbox: TX.bbox,
        },
      },
    });
    release();
    await pending;
    expect(s.downloads).toEqual([]);
  });

  it('remembers the states a route needed until Wi-Fi, then downloads them', async () => {
    const s = setup({ connection: 'metered' });
    await s.manager.noteRoute([
      { lat: 39.16, lon: -75.52 },
      { lat: 40.0, lon: -75.16 },
    ]);
    expect(s.downloads).toEqual([]);
    s.setConnection('unmetered');
    // Home in Texas on Wi-Fi: Texas, and the route's states it couldn't get before.
    await s.manager.noteLocation({ lat: 30.27, lon: -97.74 });
    expect(Object.keys(s.store.getState().installed).sort()).toEqual([
      'delaware',
      'pennsylvania',
      'texas',
    ]);
  });
});
