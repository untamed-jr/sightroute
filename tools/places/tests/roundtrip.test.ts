/**
 * The index the builder writes, read back by the relay's own search code: the two halves of the
 * format must agree.
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearIndexCache,
  searchIndex,
  type IndexBucket,
  type IndexObject,
} from '../../../workers/relay/src/placesIndex';
import { buildIndex } from '../src/build';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'sample.ndjson');

let out: string;

beforeEach(async () => {
  out = await mkdtemp(join(tmpdir(), 'places-rt-'));
  clearIndexCache();
});

afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

/** The built folder as an R2 bucket. */
function folderBucket(root: string): IndexBucket {
  return {
    async get(key, options): Promise<IndexObject | null> {
      let bytes: Buffer;
      try {
        bytes = await readFile(join(root, key));
      } catch {
        return null;
      }
      const offset = options?.range?.offset ?? 0;
      const length = options?.range?.length ?? bytes.length;
      const slice = bytes.subarray(offset, offset + length);
      return {
        etag: 'x',
        size: bytes.length,
        arrayBuffer: async () => new Uint8Array(slice).buffer,
      };
    },
  };
}

async function* linesOf(text: string): AsyncGenerator<string> {
  yield* text.split('\n');
}

describe('built index, read by the relay', () => {
  it('finds places by any word of their name, with the address the builder kept', async () => {
    await buildIndex(linesOf(await readFile(FIXTURE, 'utf8')), { outDir: out });
    const bucket = folderBucket(join(out, 'cells'));

    const pizza = await searchIndex(bucket, 'v1/', 'pizza', 39.745, -75.55);
    expect(pizza.map((h) => h.record.id)).toEqual(['de-2']);
    expect(pizza[0]!.record).toMatchObject({
      name: 'Joe’s Pizza & Pasta',
      street: '400 Market St',
      city: 'Wilmington',
      state: 'DE',
      sources: ['Foursquare'],
    });

    const joes = await searchIndex(bucket, 'v1/', "Joe's", 40.72, -74.0);
    expect(joes.map((h) => h.record.id)).toEqual(['ny-1']);

    expect(await searchIndex(bucket, 'v1/', 'old shop', 39.75, -75.55)).toEqual([]);
  });
});
