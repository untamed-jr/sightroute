import { describe, expect, it } from 'vitest';

import { fetchState, parseMd5, type FetchDeps } from '../src/fetch';
import { GEOFABRIK_FAILURE_LIMIT } from '../src/sources';

const MD5 = '0123456789abcdef0123456789abcdef';

/** In-memory files; `failing` URL prefixes throw on download; every call is recorded. */
function fakeDeps(opts: { failing?: string[]; md5?: string[] } = {}) {
  const files = new Map<string, string>();
  const calls: string[] = [];
  const md5s = [...(opts.md5 ?? [])];
  const deps: FetchDeps = {
    async download(url, dest) {
      calls.push(`download ${url}`);
      if (opts.failing?.some((p) => url.startsWith(p))) {
        files.set(dest, 'partial');
        throw new Error('curl exited with code 35');
      }
      files.set(dest, `data of ${url}`);
    },
    async text(url) {
      calls.push(`text ${url}`);
      return `${MD5}  ${url
        .split('/')
        .at(-1)
        ?.replace(/\.md5$/, '')}\n`;
    },
    async osmium(args) {
      calls.push(`osmium ${args[0]}`);
      const out = args[args.indexOf('-o') + 1] as string;
      files.set(out, `osmium ${args[0]}`);
    },
    async md5() {
      return md5s.shift() ?? MD5;
    },
    exists: async (f) => files.has(f),
    readText: async (f) => files.get(f) ?? '',
    writeText: async (f, t) => void files.set(f, t),
    remove: async (f) => void files.delete(f),
    rename: async (a, b) => {
      files.set(b, files.get(a) ?? '');
      files.delete(a);
    },
    log: () => {},
  };
  return { deps, files, calls };
}

const GEOFABRIK = 'https://download.geofabrik.de/';
const OSMFR = 'https://download.openstreetmap.fr/';
const opts = { out: '/w/state.osm.pbf', cache: '/c' };

describe('fetchState', () => {
  it('uses Geofabrik when it answers', async () => {
    const { deps, files, calls } = fakeDeps();
    const r = await fetchState('delaware', opts, deps);
    expect(r.source.kind).toBe('geofabrik');
    expect(calls).toEqual([
      'download https://download.geofabrik.de/north-america/us/delaware-latest.osm.pbf',
    ]);
    expect(files.get(opts.out)).toContain('geofabrik');
  });

  it('falls back to the openstreetmap.fr state file', async () => {
    const { deps, files } = fakeDeps({ failing: [GEOFABRIK] });
    const r = await fetchState('texas', opts, deps);
    expect(r.source.kind).toBe('osmfr-state');
    expect(files.get(opts.out)).toBe(
      'data of https://download.openstreetmap.fr/extracts/north-america/us-south/texas-latest.osm.pbf',
    );
    expect(files.get('/c/geofabrik-failures')).toBe('1\n');
  });

  it('cuts a state from its region, downloading the region once per run', async () => {
    const { deps, files, calls } = fakeDeps({ failing: [GEOFABRIK] });
    const a = await fetchState('delaware', opts, deps);
    expect(a.source.kind).toBe('osmfr-region');
    expect(a.description).toMatch(/us-south, padded bbox/);
    expect(files.get(opts.out)).toBe('osmium extract');
    expect(files.has('/c/us-south.roads.osm.pbf')).toBe(true);
    expect(files.has('/c/us-south.osm.pbf')).toBe(false); // the raw region is deleted at once
    await fetchState('maryland', opts, deps);
    const regionDownloads = calls.filter((c) => c.endsWith('/us-south.osm.pbf'));
    expect(regionDownloads).toHaveLength(1);
    expect(calls.filter((c) => c === 'osmium tags-filter')).toHaveLength(1);
    expect(calls.filter((c) => c === 'osmium extract')).toHaveLength(2);
  });

  it('stops trying Geofabrik after enough failures in a row', async () => {
    const { deps, calls } = fakeDeps({ failing: [GEOFABRIK] });
    const states = ['connecticut', 'maine', 'vermont', 'new-hampshire', 'rhode-island'];
    for (const s of states) await fetchState(s, opts, deps);
    const tries = calls.filter((c) => c.startsWith(`download ${GEOFABRIK}`));
    expect(tries).toHaveLength(GEOFABRIK_FAILURE_LIMIT);
  });

  it('resets the Geofabrik count when Geofabrik answers again', async () => {
    const { deps, files } = fakeDeps();
    files.set('/c/geofabrik-failures', '2\n');
    await fetchState('ohio', opts, deps);
    expect(files.get('/c/geofabrik-failures')).toBe('0\n');
  });

  it('retries a region whose md5 does not match once, then gives the region up', async () => {
    const bad = 'ffffffffffffffffffffffffffffffff';
    const { deps, files, calls } = fakeDeps({ failing: [GEOFABRIK], md5: [bad, bad] });
    await expect(fetchState('ohio', opts, deps)).rejects.toThrow(/md5 mismatch twice/);
    expect(calls.filter((c) => c.endsWith('/us-midwest.osm.pbf'))).toHaveLength(2);
    expect(files.has('/c/us-midwest.osm.pbf')).toBe(false);
    expect(files.has(opts.out)).toBe(false);
    // The next state of the same region doesn't download it again.
    await expect(fetchState('iowa', opts, deps)).rejects.toThrow(/already failed/);
    expect(calls.filter((c) => c.endsWith('/us-midwest.osm.pbf'))).toHaveLength(2);
  });

  it('accepts a region whose first download was corrupt and the second good', async () => {
    const { deps } = fakeDeps({ failing: [GEOFABRIK], md5: ['f'.repeat(32), MD5] });
    const r = await fetchState('ohio', opts, deps);
    expect(r.source.kind).toBe('osmfr-region');
  });

  it('fails for Alaska when Geofabrik is down, leaving no partial file', async () => {
    const { deps, files } = fakeDeps({ failing: [GEOFABRIK, OSMFR] });
    await expect(fetchState('alaska', opts, deps)).rejects.toThrow(/alaska: no source worked/);
    expect(files.has(opts.out)).toBe(false);
  });
});

describe('parseMd5', () => {
  it('reads the hash of an .md5 file', () => {
    expect(parseMd5(`${MD5.toUpperCase()}  us-south.osm.pbf\n`)).toBe(MD5);
    expect(() => parseMd5('<html>404</html>')).toThrow(/not an md5 file/);
  });
});
