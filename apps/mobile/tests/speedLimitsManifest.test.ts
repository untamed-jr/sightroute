import { describe, expect, it } from '@jest/globals';

import { parsePackManifest } from '../src/speedLimits/manifest';
import { nearBbox, statesAlong, statesNear } from '../src/speedLimits/regions';

const SHA = 'a'.repeat(64);

function entry(over: Record<string, unknown> = {}) {
  return {
    id: 'delaware',
    code: 'DE',
    name: 'Delaware',
    version: '2026-12-03',
    format: 1,
    bytes: 126_000,
    gzipBytes: 100_000,
    sha256: SHA,
    bbox: [-75.8, 38.45, -75.05, 39.85],
    ...over,
  };
}

describe('parsePackManifest', () => {
  it('reads the states', () => {
    const m = parsePackManifest({
      manifestVersion: 1,
      generatedAt: '2026-12-03T06:00:00Z',
      license: 'ODbL-1.0',
      states: [entry()],
    });
    expect(m).toEqual({ generatedAt: '2026-12-03T06:00:00Z', states: [entry()] });
  });

  it('rejects another manifest version or a broken shape', () => {
    expect(parsePackManifest({ manifestVersion: 2, generatedAt: 'x', states: [] })).toBeNull();
    expect(parsePackManifest({ manifestVersion: 1, states: [] })).toBeNull();
    expect(parsePackManifest(null)).toBeNull();
    expect(parsePackManifest('{}')).toBeNull();
  });

  it('leaves out states it cannot use: unknown format, bad hash, path-like id, bad bbox', () => {
    const m = parsePackManifest({
      manifestVersion: 1,
      generatedAt: 'x',
      states: [
        entry({ format: 2 }),
        entry({ sha256: 'xyz' }),
        entry({ id: '../etc' }),
        entry({ bbox: [1, 2, 0, 3] }),
        entry({ bytes: -1 }),
        entry({ id: 'new-york', code: 'NY', name: 'New York' }),
      ],
    });
    expect(m?.states.map((s) => s.id)).toEqual(['new-york']);
  });
});

const DE = {
  id: 'delaware',
  bbox: [-75.8, 38.45, -75.05, 39.85] as [number, number, number, number],
};
const MD = {
  id: 'maryland',
  bbox: [-79.49, 37.91, -75.05, 39.73] as [number, number, number, number],
};
const PA = {
  id: 'pennsylvania',
  bbox: [-80.52, 39.72, -74.69, 42.27] as [number, number, number, number],
};
const TX = {
  id: 'texas',
  bbox: [-106.65, 25.84, -93.51, 36.5] as [number, number, number, number],
};
const ALL = [DE, MD, PA, TX];

describe('states near a point', () => {
  it('is every state whose bbox holds it: bboxes overlap', () => {
    // Dover, DE: inside Delaware's and Maryland's boxes.
    expect(statesNear(ALL, { lat: 39.16, lon: -75.52 }).map((s) => s.id)).toEqual([
      'delaware',
      'maryland',
    ]);
    // Austin, TX: only Texas.
    expect(statesNear(ALL, { lat: 30.27, lon: -97.74 }).map((s) => s.id)).toEqual(['texas']);
  });

  it('adds a state within the margin of its box', () => {
    // Wilmington, DE is about 15 km south of Pennsylvania's box edge (39.72) ... and inside it.
    const p = { lat: 39.6, lon: -75.55 };
    expect(statesNear(ALL, p).map((s) => s.id)).toEqual(['delaware', 'maryland']);
    expect(statesNear(ALL, p, 30_000).map((s) => s.id)).toEqual([
      'delaware',
      'maryland',
      'pennsylvania',
    ]);
  });

  it('nearBbox measures the margin in metres', () => {
    const box: [number, number, number, number] = [0, 0, 1, 1];
    expect(nearBbox(box, { lat: 1.2, lon: 0.5 }, 20_000)).toBe(false); // 22 km north
    expect(nearBbox(box, { lat: 1.2, lon: 0.5 }, 25_000)).toBe(true);
  });
});

describe('states along a route', () => {
  it('lists the states a route crosses in order, sampling long segments', () => {
    // Austin to Philadelphia as one straight segment (for the test): it enters Maryland's box,
    // then clips Delaware's, then Pennsylvania's.
    const shape = [
      { lat: 30.27, lon: -97.74 },
      { lat: 39.95, lon: -75.16 },
    ];
    expect(statesAlong(ALL, shape).map((s) => s.id)).toEqual([
      'texas',
      'maryland',
      'delaware',
      'pennsylvania',
    ]);
  });
});
