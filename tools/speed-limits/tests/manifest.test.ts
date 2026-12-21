import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runManifest } from '../src/cli';
import { PackBuilder } from '../src/encode';
import { roadClassCode } from '../src/format';
import {
  buildManifest,
  mergeManifest,
  packBbox,
  PACK_MANIFEST_VERSION,
  type ManifestState,
} from '../src/manifest';
import { US_STATES, stateBySlug } from '../src/states';

function packBytes(coords: [number, number][]): Uint8Array {
  const b = new PackBuilder();
  b.add({
    coords,
    classCode: roadClassCode('primary'),
    forward: 45,
    backward: 45,
    oneway: false,
    unitAssumed: false,
  });
  return b.build().bytes;
}

const DE = packBytes([
  [-75.6, 39.71],
  [-75.41, 39.12],
]);

describe('US states', () => {
  it('lists the 50 states and DC once each, with Geofabrik slugs and USPS codes', () => {
    expect(US_STATES).toHaveLength(51);
    expect(new Set(US_STATES.map((s) => s.slug)).size).toBe(51);
    expect(new Set(US_STATES.map((s) => s.code)).size).toBe(51);
    for (const s of US_STATES) {
      expect(s.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(s.code).toMatch(/^[A-Z]{2}$/);
    }
    expect(stateBySlug('district-of-columbia')?.code).toBe('DC');
    expect(stateBySlug('new-york')?.name).toBe('New York');
    expect(stateBySlug('atlantis')).toBeUndefined();
  });
});

describe('pack bbox', () => {
  it('is the outer edge of the occupied tiles, in degrees', () => {
    // Tiles are 0.05 degrees: -75.6..-75.41 spans tiles -1512..-1509, 39.12..39.71 rows 782..794.
    expect(packBbox(DE)).toEqual([-75.6, 39.1, -75.4, 39.75]);
  });
});

describe('manifest', () => {
  it('lists each pack with its raw and gzip sizes, raw SHA-256, bbox and format', () => {
    const gz = gzipSync(DE);
    const m = buildManifest([{ slug: 'delaware', raw: DE, gzip: gz }], {
      version: '2026-12-21',
      generatedAt: '2026-12-21T03:00:00.000Z',
    });
    expect(m).toEqual({
      manifestVersion: PACK_MANIFEST_VERSION,
      generatedAt: '2026-12-21T03:00:00.000Z',
      license: 'ODbL-1.0',
      attribution: '© OpenStreetMap contributors',
      states: [
        {
          id: 'delaware',
          code: 'DE',
          name: 'Delaware',
          version: '2026-12-21',
          format: 1,
          bytes: DE.length,
          gzipBytes: gz.length,
          sha256: createHash('sha256').update(DE).digest('hex'),
          bbox: [-75.6, 39.1, -75.4, 39.75],
        },
      ],
    });
  });

  it('refuses a slug that is not a state, and keeps the states in name order', () => {
    expect(() =>
      buildManifest([{ slug: 'atlantis', raw: DE, gzip: gzipSync(DE) }], { version: 'v' }),
    ).toThrow(/atlantis/);
    const m = buildManifest(
      [
        { slug: 'new-york', raw: DE, gzip: gzipSync(DE) },
        { slug: 'delaware', raw: DE, gzip: gzipSync(DE) },
      ],
      { version: 'v' },
    );
    expect(m.states.map((s) => s.id)).toEqual(['delaware', 'new-york']);
  });

  it('refuses a gzip file that is not the raw pack compressed', () => {
    expect(() =>
      buildManifest([{ slug: 'delaware', raw: DE, gzip: gzipSync(new Uint8Array(3)) }], {
        version: 'v',
      }),
    ).toThrow(/delaware/);
  });
});

const OLD: ManifestState = {
  id: 'new-york',
  code: 'NY',
  name: 'New York',
  version: '2026-11-03',
  format: 1,
  bytes: 4000,
  gzipBytes: 3200,
  sha256: 'a'.repeat(64),
  bbox: [-79.8, 40.45, -71.8, 45.05],
};

function previousManifest(states: unknown[], manifestVersion = PACK_MANIFEST_VERSION) {
  return {
    manifestVersion,
    generatedAt: '2026-11-03T06:00:00.000Z',
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    states,
  };
}

describe('manifest of a partial run', () => {
  const built = () =>
    buildManifest([{ slug: 'delaware', raw: DE, gzip: gzipSync(DE) }], {
      version: '2026-12-21',
      generatedAt: '2026-12-21T03:00:00.000Z',
    });

  it('keeps the previous entry, unchanged, of a state not built in this run', () => {
    const m = mergeManifest(built(), previousManifest([OLD]));
    expect(m.states.map((s) => s.id)).toEqual(['delaware', 'new-york']);
    expect(m.states[1]).toEqual(OLD);
    expect(m.generatedAt).toBe('2026-12-21T03:00:00.000Z');
  });

  it('prefers this run’s pack over the previous entry', () => {
    const oldDelaware = { ...OLD, id: 'delaware', code: 'DE', name: 'Delaware' };
    const m = mergeManifest(built(), previousManifest([oldDelaware]));
    expect(m.states).toHaveLength(1);
    expect(m.states[0]?.version).toBe('2026-12-21');
  });

  it('drops previous entries that are malformed, duplicated or not a state', () => {
    const m = mergeManifest(
      built(),
      previousManifest([
        { ...OLD, id: 'atlantis' },
        { ...OLD, sha256: 'not hex' },
        { ...OLD, bbox: [1, 2, 3] },
        null,
        OLD,
        { ...OLD, version: 'duplicate' },
      ]),
    );
    expect(m.states.map((s) => `${s.id} ${s.version}`)).toEqual([
      'delaware 2026-12-21',
      'new-york 2026-11-03',
    ]);
  });

  it('ignores a previous manifest of another version, or none', () => {
    expect(mergeManifest(built(), previousManifest([OLD], 99)).states).toHaveLength(1);
    expect(mergeManifest(built(), null).states).toHaveLength(1);
    expect(mergeManifest(built(), 'garbage').states).toHaveLength(1);
  });
});

describe('manifest command', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'srsl-manifest-'));
    await writeFile(join(dir, 'delaware.srsl'), DE);
    await writeFile(join(dir, 'delaware.srsl.gz'), gzipSync(DE));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('writes manifest.json for the packs in a directory', async () => {
    await runManifest(['--dir', dir, '--version', '2026-12-21'], '/');
    const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    expect(m.states.map((s: { id: string }) => s.id)).toEqual(['delaware']);
    expect(m.states[0].version).toBe('2026-12-21');
  });

  it('with --require-all, fails unless every state was built', async () => {
    await expect(
      runManifest(['--dir', dir, '--version', 'v', '--require-all'], '/'),
    ).rejects.toThrow(/missing 50 states: alabama/);
  });

  it('with --previous, keeps the entries of states not built', async () => {
    const prev = join(dir, 'previous.json');
    await writeFile(prev, JSON.stringify(previousManifest([OLD])));
    await runManifest(['--dir', dir, '--version', 'v', '--previous', prev], '/');
    const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    expect(m.states.map((s: { id: string }) => s.id)).toEqual(['delaware', 'new-york']);
  });

  it('with --previous, treats a missing file as no previous manifest', async () => {
    await runManifest(['--dir', dir, '--version', 'v', '--previous', join(dir, 'nope.json')], '/');
    const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    expect(m.states.map((s: { id: string }) => s.id)).toEqual(['delaware']);
  });

  it('with --previous, fails on a file that is not JSON', async () => {
    const prev = join(dir, 'previous.json');
    await writeFile(prev, '<html>');
    await expect(
      runManifest(['--dir', dir, '--version', 'v', '--previous', prev], '/'),
    ).rejects.toThrow();
  });
});
