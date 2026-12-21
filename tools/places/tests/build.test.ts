import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cellId,
  decodeRecord,
  groupOf,
  parseDirectory,
  parseHeader,
  SPLIT_RECORDS,
  type BlockRef,
} from '../../../workers/relay/src/placesFormat';
import {
  buildIndex,
  DEFAULT_MIN_CONFIDENCE,
  MAX_BLOCK_RECORDS,
  toRecord,
  type InputRow,
} from '../src/build';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'sample.ndjson');

async function* linesOf(text: string): AsyncGenerator<string> {
  yield* text.split('\n');
}

let out: string;

beforeEach(async () => {
  out = await mkdtemp(join(tmpdir(), 'places-test-'));
});

afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

interface Cell {
  keys: string[];
  blocks: Map<string, BlockRef>;
  bytes: Buffer;
}

/** A cell file with every group's directory read. */
async function readCell(id: string): Promise<Cell> {
  const bytes = await readFile(join(out, 'cells', 'v1', `${id}.srp`));
  const header = parseHeader(bytes);
  if (header === null || typeof header !== 'object') throw new Error('bad header');
  const keys: string[] = [];
  const blocks = new Map<string, BlockRef>();
  for (const [group, ref] of header.groups) {
    const dir = parseDirectory(bytes.subarray(ref.offset, ref.offset + ref.bytes), header.size);
    for (const key of dir.keys) {
      expect(groupOf(key)).toBe(group);
      keys.push(key);
      blocks.set(key, dir.blocks.get(key)!);
    }
  }
  return { keys, blocks, bytes };
}

function block(cell: Cell, key: string): string[] {
  const ref = cell.blocks.get(key);
  if (!ref) return [];
  const raw = inflateRawSync(cell.bytes.subarray(ref.offset, ref.offset + ref.bytes));
  return raw.toString('utf8').split('\n').filter(Boolean);
}

describe('toRecord', () => {
  const row: InputRow = {
    id: 'x',
    name: ' Café Olé ',
    lat: 39.1,
    lon: -75.1,
    category: null,
    alternates: ['a', 'b', 'c', 'd'],
    street: '1 Main St',
    city: 'Dover',
    region: 'US-DE',
    postcode: '19901-1234',
    phone: null,
    website: 'https://cafe.example/menu?utm_source=x',
    confidence: 0.5,
    operating_status: null,
    datasets: ['meta', 'Overture', 'meta', 'Overture-signals', 'Foursquare'],
    licenses: [],
  };

  it('keeps the fields the index needs, trimmed', () => {
    expect(toRecord(row)).toEqual({
      id: 'x',
      name: 'Café Olé',
      norm: 'cafe ole',
      lat: 39.1,
      lon: -75.1,
      category: '',
      alternates: ['a', 'b', 'c'],
      street: '1 Main St',
      city: 'Dover',
      state: 'DE',
      postcode: '19901',
      phone: '',
      website: 'https://cafe.example/menu',
      confidence: 0.5,
      sources: ['meta', 'Foursquare'],
    });
  });

  it('reads a bare state code and ignores anything else', () => {
    expect(toRecord({ ...row, region: 'NY' })?.state).toBe('NY');
    expect(toRecord({ ...row, region: 'New York' })?.state).toBe('');
  });

  it('refuses a place with no usable name or point', () => {
    expect(toRecord({ ...row, name: '  ' })).toBeNull();
    expect(toRecord({ ...row, name: '!!!' })).toBeNull();
    expect(toRecord({ ...row, lat: Number.NaN })).toBeNull();
  });
});

describe('buildIndex', () => {
  it('writes one file per cell and reports what it kept and dropped', async () => {
    const report = await buildIndex(linesOf(await readFile(FIXTURE, 'utf8')), { outDir: out });
    expect(DEFAULT_MIN_CONFIDENCE).toBe(0.4);
    expect(report.rowsRead).toBe(7);
    expect(report.kept).toBe(3);
    expect(report.dropped).toEqual({ closed: 2, lowConfidence: 1, noName: 1, badPoint: 0 });
    expect(report.keptAtConfidence['0']).toBe(4);
    expect(report.keptAtConfidence['0.4']).toBe(3);
    expect(report.keptAtConfidence['0.5']).toBe(2);
    expect(report.states).toEqual({ DE: 2, NY: 1 });
    expect(report.datasets).toEqual({ meta: 1, Foursquare: 1, BrightQuery: 1 });
    expect(report.licenses).toEqual({ 'CDLA-Permissive-2.0': 3, 'Apache-2.0': 1 });
    expect(report.withPhone).toBe(2);
    expect(report.withWebsite).toBe(1);
    expect(report.cells).toBe(2);

    const files = (await readdir(join(out, 'cells', 'v1'))).sort();
    expect(files).toEqual([`${cellId(39.7456, -75.5487)}.srp`, `${cellId(40.7158, -73.997)}.srp`]);
    const written = JSON.parse(await readFile(join(out, 'report.json'), 'utf8')) as {
      kept: number;
    };
    expect(written.kept).toBe(3);
  });

  it('files each place under every word of its name', async () => {
    await buildIndex(linesOf(await readFile(FIXTURE, 'utf8')), { outDir: out });
    const de = await readCell(cellId(39.7456, -75.5487));
    expect(de.keys).toEqual(['jo', 'pa', 'pi', 'ro', 'ta']);
    const jo = block(de, 'jo').map(decodeRecord);
    expect(jo).toHaveLength(1);
    expect(jo[0]).toMatchObject({ name: 'Joe’s Pizza & Pasta', norm: 'joes pizza and pasta' });
    expect(block(de, 'ta').map((l) => decodeRecord(l)?.id)).toEqual(['de-1']);
    expect(de.blocks.get('ro')?.count).toBe(1);
  });

  it('honours a different confidence cut-off', async () => {
    const report = await buildIndex(linesOf(await readFile(FIXTURE, 'utf8')), {
      outDir: out,
      minConfidence: 0.2,
    });
    expect(report.kept).toBe(4);
  });

  it('splits a crowded bucket by the next letter', async () => {
    const rows: string[] = [];
    for (let i = 0; i <= SPLIT_RECORDS; i++) {
      rows.push(
        JSON.stringify({
          id: `j${i}`,
          name: `${i % 2 ? 'Joes' : 'Johns'} Shop ${i}`,
          lat: 39.7,
          lon: -75.5,
          confidence: 0.9,
          region: 'US-DE',
        }),
      );
    }
    rows.push(JSON.stringify({ id: 'jo', name: 'Jo Jo', lat: 39.7, lon: -75.5, confidence: 0.9 }));
    await buildIndex(linesOf(rows.join('\n')), { outDir: out });
    const cell = await readCell(cellId(39.7, -75.5));
    const keys = cell.keys;
    expect(keys).toContain('joe');
    expect(keys).toContain('joh');
    expect(keys).toContain('jo_');
    expect(keys).not.toContain('jo');
    expect(block(cell, 'jo_').map((l) => decodeRecord(l)?.id)).toEqual(['jo']);
  });

  it('keeps only the likeliest places in a block that cannot be split further', async () => {
    const rows: string[] = [];
    for (let i = 0; i < MAX_BLOCK_RECORDS + 5; i++) {
      rows.push(
        JSON.stringify({
          id: `a${i}`,
          name: `Amarillo ${String.fromCharCode(97 + (i % 26))}${i}`,
          lat: 35.2,
          lon: -101.8,
          confidence: i < 5 ? 0.41 : 0.9,
        }),
      );
    }
    const report = await buildIndex(linesOf(rows.join('\n')), { outDir: out });
    const cell = await readCell(cellId(35.2, -101.8));
    const ids = block(cell, 'amarillo').map((l) => decodeRecord(l)?.id);
    expect(ids).toHaveLength(MAX_BLOCK_RECORDS);
    expect(ids).not.toContain('a0');
    expect(report.trimmedBlocks).toBe(1);
    // Still findable by their other word.
    expect(report.kept).toBe(MAX_BLOCK_RECORDS + 5);
  });

  it('refuses input that is not grouped by cell', async () => {
    const a = JSON.stringify({ id: 'a', name: 'A Shop', lat: 39.7, lon: -75.5, confidence: 1 });
    const b = JSON.stringify({ id: 'b', name: 'B Shop', lat: 40.7, lon: -74, confidence: 1 });
    await expect(buildIndex(linesOf([a, b, a].join('\n')), { outDir: out })).rejects.toThrow(
      /sorted by cell/,
    );
  });
});
