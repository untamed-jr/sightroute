/**
 * Reading the business-search index from R2: which cells and blocks are read, how matches are
 * ranked, and how the reads are cached.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  cellId,
  encodeRecord,
  formatHeader,
  normalizeName,
  bucketKeysFor,
  type PlaceRecord,
} from '../src/placesFormat';
import {
  clearIndexCache,
  HEADER_READ_BYTES,
  needsFallback,
  searchIndex,
  textScore,
  type IndexBucket,
  type IndexObject,
} from '../src/placesIndex';

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function place(id: string, name: string, lat: number, lon: number, confidence = 0.9): PlaceRecord {
  return {
    id,
    name,
    norm: normalizeName(name),
    lat,
    lon,
    category: 'restaurant',
    alternates: [],
    street: '1 Main St',
    city: 'Wilmington',
    state: 'DE',
    postcode: '19801',
    phone: '',
    website: '',
    confidence,
    sources: ['meta'],
  };
}

/** A cell file the way the builder writes it (two-letter keys, no splits). */
async function cellFile(records: PlaceRecord[], pad = 0): Promise<Uint8Array> {
  const buckets = new Map<string, string[]>();
  for (const r of records) {
    for (const key of bucketKeysFor(r.norm)) {
      const lines = buckets.get(key) ?? [];
      lines.push(encodeRecord(r));
      buckets.set(key, lines);
    }
  }
  const keys = [...buckets.keys()].sort();
  const bodies: Uint8Array[] = [];
  // `pad` adds an unused block first, to push the others past the first read.
  if (pad > 0) bodies.push(new Uint8Array(pad));
  const entries = pad > 0 ? [{ key: '00', bytes: pad, count: 0 }] : [];
  for (const key of keys) {
    const body = await deflate(buckets.get(key)!.join('\n') + '\n');
    bodies.push(body);
    entries.push({ key, bytes: body.length, count: buckets.get(key)!.length });
  }
  const head = new TextEncoder().encode(formatHeader(entries));
  const out = new Uint8Array(head.length + bodies.reduce((n, b) => n + b.length, 0));
  out.set(head, 0);
  let offset = head.length;
  for (const b of bodies) {
    out.set(b, offset);
    offset += b.length;
  }
  return out;
}

interface Read {
  key: string;
  offset: number;
  length: number;
}

class FakeBucket implements IndexBucket {
  reads: Read[] = [];
  files = new Map<string, { bytes: Uint8Array; etag: string }>();

  put(key: string, bytes: Uint8Array, etag = 'e1'): void {
    this.files.set(key, { bytes, etag });
  }

  async get(
    key: string,
    options?: { range?: { offset: number; length: number }; onlyIf?: { etagMatches?: string } },
  ): Promise<IndexObject | null> {
    const file = this.files.get(key);
    const offset = options?.range?.offset ?? 0;
    const length = options?.range?.length ?? Number.MAX_SAFE_INTEGER;
    this.reads.push({ key, offset, length });
    if (!file) return null;
    if (options?.onlyIf?.etagMatches && options.onlyIf.etagMatches !== file.etag) {
      return { etag: file.etag, size: file.bytes.length };
    }
    const slice = file.bytes.slice(offset, Math.min(file.bytes.length, offset + length));
    return {
      etag: file.etag,
      size: file.bytes.length,
      arrayBuffer: async () =>
        slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength),
    };
  }
}

const HERE = { lat: 39.745, lon: -75.55 };
let bucket: FakeBucket;

beforeEach(() => {
  clearIndexCache();
  bucket = new FakeBucket();
});

describe('textScore', () => {
  it('ranks an exact name over a name that starts with the query over a word match', () => {
    const exact = textScore(['joes', 'pizza'], 'joes pizza');
    const starts = textScore(['joes', 'pizza'], 'joes pizza and pasta');
    const first = textScore(['joes', 'pa'], 'joes pizza and pasta');
    const word = textScore(['pizza'], 'joes pizza');
    expect(exact).toBeGreaterThan(starts);
    expect(starts).toBeGreaterThan(first);
    expect(first).toBeGreaterThan(word);
    expect(textScore(['joes'], 'the joes')).toBe(textScore(['joes'], 'joes'));
  });

  it('matches one-letter words of the name too', () => {
    expect(textScore(['s', 'roofing'], 'a and s roofing')).toBe(1);
    expect(textScore(['thomas', 'j'], 'thomas j mckenna')).toBe(0.85);
  });

  it('is zero when a query word starts no word of the name', () => {
    expect(textScore(['joes', 'tacos'], 'joes pizza')).toBe(0);
    expect(textScore(['izza'], 'joes pizza')).toBe(0);
  });
});

describe('searchIndex', () => {
  it('finds a business by its name words near the point, nearest and closest match first', async () => {
    bucket.put(
      `v1/${cellId(HERE.lat, HERE.lon)}.srp`,
      await cellFile([
        place('far', "Rosa's Tacos", 39.9, -75.4),
        place('near', "Rosa's Tacos", 39.746, -75.551),
        place('other', 'Rosalind Hair', 39.745, -75.55),
        place('nomatch', 'Joe Pizza', 39.745, -75.55),
      ]),
    );
    const hits = await searchIndex(bucket, 'v1/', "rosa's ta", HERE.lat, HERE.lon);
    expect(hits.map((h) => h.record.id)).toEqual(['near', 'far']);
    expect(hits[0]!.distanceM).toBeLessThan(200);
  });

  it('matches a word anywhere in the name, and & as and', async () => {
    bucket.put(
      `v1/${cellId(HERE.lat, HERE.lon)}.srp`,
      await cellFile([place('bb', 'Bed Bath & Beyond', 39.745, -75.55)]),
    );
    expect((await searchIndex(bucket, 'v1/', 'beyond', HERE.lat, HERE.lon))[0]?.record.id).toBe(
      'bb',
    );
    expect(
      (await searchIndex(bucket, 'v1/', 'bath and beyond', HERE.lat, HERE.lon))[0]?.record.id,
    ).toBe('bb');
  });

  it('reads the header and the block from one read when the cell is small', async () => {
    const key = `v1/${cellId(HERE.lat, HERE.lon)}.srp`;
    bucket.put(key, await cellFile([place('a', 'Joes Pizza', 39.745, -75.55)]));
    await searchIndex(bucket, 'v1/', 'joes', HERE.lat, HERE.lon);
    expect(bucket.reads.filter((r) => r.key === key)).toEqual([
      { key, offset: 0, length: HEADER_READ_BYTES },
    ]);
  });

  it('reads only the block it needs from a large cell, and caches the header', async () => {
    const key = `v1/${cellId(HERE.lat, HERE.lon)}.srp`;
    bucket.put(
      key,
      await cellFile([place('a', 'Joes Pizza', 39.745, -75.55)], HEADER_READ_BYTES + 10),
    );
    await searchIndex(bucket, 'v1/', 'pizza', HERE.lat, HERE.lon);
    const reads = bucket.reads.filter((r) => r.key === key);
    expect(reads).toHaveLength(2);
    expect(reads[1]!.offset).toBeGreaterThan(HEADER_READ_BYTES);
    expect(reads[1]!.length).toBeLessThan(200);

    bucket.reads = [];
    await searchIndex(bucket, 'v1/', 'pizza', HERE.lat, HERE.lon);
    // Header and block both remembered.
    expect(bucket.reads.filter((r) => r.key === key)).toEqual([]);
  });

  it('reads again when the file was replaced since its header was cached', async () => {
    const key = `v1/${cellId(HERE.lat, HERE.lon)}.srp`;
    bucket.put(
      key,
      await cellFile([place('old', 'Joes Pizza', 39.745, -75.55)], HEADER_READ_BYTES),
    );
    await searchIndex(bucket, 'v1/', 'joes', HERE.lat, HERE.lon);
    bucket.put(
      key,
      await cellFile([place('new', 'Joes Pizzeria', 39.745, -75.55)], HEADER_READ_BYTES),
      'e2',
    );
    // The cached header still lists `pi`; reading it against the old etag fails, so the header
    // is read again.
    const hits = await searchIndex(bucket, 'v1/', 'pizz', HERE.lat, HERE.lon);
    expect(hits.map((h) => h.record.id)).toEqual(['new']);
  });

  it('remembers that a cell has no file', async () => {
    await searchIndex(bucket, 'v1/', 'joes', HERE.lat, HERE.lon);
    const first = bucket.reads.length;
    expect(first).toBeGreaterThan(0);
    await searchIndex(bucket, 'v1/', 'joes', HERE.lat, HERE.lon);
    expect(bucket.reads.length).toBe(first);
  });

  it('finds a name with one-letter words, which are not indexed', async () => {
    bucket.put(
      `v1/${cellId(HERE.lat, HERE.lon)}.srp`,
      await cellFile([
        place('law', 'Law Offices Thomas J Mckenna', 39.745, -75.55),
        place('as', 'A & S Roofing', 39.745, -75.55),
      ]),
    );
    const law = await searchIndex(
      bucket,
      'v1/',
      'Law Offices Thomas J Mckenna',
      HERE.lat,
      HERE.lon,
    );
    expect(law.map((h) => h.record.id)).toEqual(['law']);
    const as = await searchIndex(bucket, 'v1/', 'A & S Roofing', HERE.lat, HERE.lon);
    expect(as.map((h) => h.record.id)).toEqual(['as']);
  });

  it('finds nothing for a query of stop words or punctuation only', async () => {
    expect(await searchIndex(bucket, 'v1/', '!!!', HERE.lat, HERE.lon)).toEqual([]);
    expect(bucket.reads).toEqual([]);
  });

  it('caps the results', async () => {
    const many = Array.from({ length: 30 }, (_, i) => place(`p${i}`, `Joes ${i}`, 39.745, -75.55));
    bucket.put(`v1/${cellId(HERE.lat, HERE.lon)}.srp`, await cellFile(many));
    expect(await searchIndex(bucket, 'v1/', 'joes', HERE.lat, HERE.lon)).toHaveLength(10);
  });
});

describe('needsFallback', () => {
  it('asks for more when fewer than three good matches and no exact name', async () => {
    bucket.put(
      `v1/${cellId(HERE.lat, HERE.lon)}.srp`,
      await cellFile([
        place('a', 'Joes Pizza', 39.745, -75.55),
        place('b', 'Joes Pasta', 39.745, -75.55),
        place('c', 'Joes Grill', 39.745, -75.55),
        place('d', 'Pizza Joes', 39.745, -75.55),
      ]),
    );
    const three = await searchIndex(bucket, 'v1/', 'joes', HERE.lat, HERE.lon);
    expect(needsFallback(three)).toBe(false);
    const one = await searchIndex(bucket, 'v1/', 'joes gr', HERE.lat, HERE.lon);
    expect(needsFallback(one)).toBe(true);
    const exact = await searchIndex(bucket, 'v1/', 'joes grill', HERE.lat, HERE.lon);
    expect(needsFallback(exact)).toBe(false);
    expect(needsFallback([])).toBe(true);
  });
});
