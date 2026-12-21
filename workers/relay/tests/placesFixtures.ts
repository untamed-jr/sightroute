/** Index files and a fake R2 bucket for the business-search tests. */

import {
  bucketKeysFor,
  encodeRecord,
  formatHeader,
  normalizeName,
  type PlaceRecord,
} from '../src/placesFormat';
import type { IndexBucket, IndexObject } from '../src/placesIndex';

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function place(
  id: string,
  name: string,
  lat: number,
  lon: number,
  confidence = 0.9,
): PlaceRecord {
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

/**
 * A cell file the way the builder writes it: two-letter keys, or longer ones under the prefixes
 * in `split`, as the builder does for a dense cell.
 */
export async function cellFile(
  records: PlaceRecord[],
  pad = 0,
  split: ReadonlySet<string> = new Set(),
): Promise<Uint8Array> {
  const buckets = new Map<string, string[]>();
  for (const r of records) {
    for (const key of bucketKeysFor(r.norm, split)) {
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

export interface Read {
  key: string;
  offset: number;
  length: number;
}

export class FakeBucket implements IndexBucket {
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
