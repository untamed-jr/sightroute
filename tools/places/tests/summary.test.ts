import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlaceRecord } from '../../../workers/relay/src/placesFormat';
import type { BuildReport } from '../src/build';
import { D1Estimate } from '../src/d1';
import { formatBytes, formatSummary } from '../src/summary';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'places-d1-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const record: PlaceRecord = {
  id: 'a',
  name: "Rosa's Tacos",
  norm: 'rosas tacos',
  lat: 39.7,
  lon: -75.5,
  category: 'mexican_restaurant',
  alternates: [],
  street: '12 Main St',
  city: 'Wilmington',
  state: 'DE',
  postcode: '19801',
  phone: '',
  website: '',
  confidence: 0.9,
  sources: ['meta'],
};

describe('D1Estimate', () => {
  it('puts every nth place in an SQLite FTS5 database and scales its size', () => {
    const d1 = new D1Estimate(join(dir, 'd1.sqlite'), 2);
    for (let i = 0; i < 10; i++) d1.add({ ...record, id: `p${i}` }, '259_209');
    const result = d1.finish();
    expect(result.sampleEvery).toBe(2);
    expect(result.sampledRows).toBe(5);
    expect(result.sampleBytes).toBeGreaterThan(0);
    expect(result.estimatedBytes).toBe(result.sampleBytes * 2);
    expect(result.rowsWrittenAtLeast).toBe(20);
  });
});

describe('formatSummary', () => {
  const report: BuildReport = {
    format: 'SRP1',
    cellDeg: 0.5,
    prefix: 'v1/',
    minConfidence: 0.4,
    rowsRead: 1000,
    kept: 800,
    dropped: { closed: 50, lowConfidence: 120, noName: 30, badPoint: 0 },
    keptAtConfidence: { '0': 920, '0.4': 800, '0.6': 700 },
    states: { DE: 300, NY: 500 },
    datasets: { meta: 600, Foursquare: 100 },
    licenses: { 'CDLA-Permissive-2.0': 790, 'Apache-2.0': 100 },
    withPhone: 600,
    withWebsite: 400,
    cells: 12,
    blocks: 300,
    bytes: 2_500_000,
    recordBytes: 1_000_000,
    rawBlockBytes: 2_200_000,
    largestCell: { id: '261_211', bytes: 900_000, records: 400 },
    cellBytesP50: 100_000,
    cellBytesP95: 800_000,
    largestBlock: { cell: '261_211', key: 'st', bytes: 20_000, rawBytes: 70_000, count: 500 },
    blocksOver64k: 1,
    trimmedBlocks: 0,
    buildSeconds: 12.5,
  };

  it('reports the totals, the cut-offs, the sources and the storage options', () => {
    const md = formatSummary(report, {
      release: '2026-12-16.0',
      extractSeconds: 300,
      d1: {
        sampleEvery: 10,
        sampledRows: 80,
        sampleBytes: 40_000,
        estimatedBytes: 400_000,
        rowsWrittenAtLeast: 1600,
      },
      ndjsonGzBytes: 300_000,
    });
    expect(md).toContain('## Business-search index (Overture Maps Places 2026-12-16.0)');
    expect(md).toContain('| Places kept | 800 |');
    expect(md).toContain('| 0.6 | 700 |');
    expect(md).toContain('| Foursquare | 100 |');
    expect(md).toContain('| Apache-2.0 | 100 |');
    expect(md).toContain('R2 cell files');
    expect(md).toContain('2.4 MB');
    expect(md).toContain('D1 (SQLite + FTS5)');
    expect(md).toContain('| DE | 300 |');
    expect(md).toContain('5 min 0 s');
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.00 GB');
  });
});
