/**
 * Business search over the self-hosted Overture Maps Places index in R2 (`placesFormat.ts`).
 *
 * A query reads the cells within {@link SEARCH_RADIUS_M} of the (already rounded) point. For each:
 * the first {@link HEADER_READ_BYTES} (the group list, and for most cells the whole file), then
 * the directories of the query's two longest words' groups, then the block of whichever of them
 * holds fewer places. Small cells need the one read; a dense city cell three, each small. A word
 * that may be two words of a name written as one ("wholefoods") also reads its first word's own
 * block when that word has one (`joinedLookupKeys`), so no index rebuild is needed for it. Nothing
 * leaves Cloudflare: the index is ours, so no third party sees the query.
 *
 * Headers and blocks are kept in this isolate's memory (a small LRU, nothing written anywhere),
 * so a busy area is answered without reading R2 at all. A cached header is trusted for
 * {@link HEADER_TTL_MS}; a block read is made against the header's etag, so a file replaced by a
 * monthly refresh is noticed at the first block read and its header read again.
 */

import {
  cellsNear,
  decodeRecord,
  distanceMeters,
  groupOf,
  joinedLookupKeys,
  lookupKeys,
  MIN_JOINED_REST,
  parseDirectory,
  parseHeader,
  queryTokens,
  STOP_WORDS,
  type CellHeader,
  type Directory,
  type PlaceRecord,
} from './placesFormat';

/** Cells with any part this close to the point are read. */
export const SEARCH_RADIUS_M = 25_000;
/**
 * Most index cells read for one query, nearest first. Inside the US a 25 km circle touches at most
 * 8 cells (in Alaska); only far north, where a degree of longitude is short, would it touch more.
 */
export const MAX_CELLS_PER_QUERY = 9;
/** Matches farther than this are dropped (a cell read can reach past the radius). */
export const MAX_DISTANCE_M = 40_000;
/** The first read of a cell: its header, and for most cells everything. */
export const HEADER_READ_BYTES = 64 * 1024;
/** When a short word spans several blocks, read at most this much of them. */
export const MAX_SPAN_BYTES = 192 * 1024;
export const MAX_RESULTS = 10;
export const HEADER_TTL_MS = 10 * 60_000;
/** Memory for cached headers and blocks in one isolate (Workers allow 128 MB). */
export const CACHE_BYTES = 24 * 1024 * 1024;

/** What the index needs from an R2 bucket binding (`R2Bucket` fits). */
export interface IndexObject {
  etag: string;
  size: number;
  /** Absent when an `onlyIf` condition failed. */
  arrayBuffer?: () => Promise<ArrayBuffer>;
}

export interface IndexBucket {
  get(
    key: string,
    options?: { range?: { offset: number; length: number }; onlyIf?: { etagMatches?: string } },
  ): Promise<IndexObject | null>;
}

export interface IndexHit {
  record: PlaceRecord;
  distanceM: number;
  /** How well the name matches the query, 0 to 1 (`textScore`). */
  text: number;
  score: number;
}

// --- Isolate cache ------------------------------------------------------------------------------

interface CachedHead {
  /** null: the cell has no file. */
  header: CellHeader | null;
  etag: string;
  /** The bytes of the first read, which may hold blocks too. */
  head: Uint8Array;
  at: number;
}

class ByteLru<V> {
  private map = new Map<string, { value: V; bytes: number }>();
  private used = 0;

  constructor(private readonly budget: number) {}

  get(key: string): V | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key: string, value: V, bytes: number): void {
    this.delete(key);
    if (bytes > this.budget) return;
    this.map.set(key, { value, bytes });
    this.used += bytes;
    while (this.used > this.budget) {
      const oldest = this.map.keys().next().value as string;
      this.delete(oldest);
    }
  }

  delete(key: string): void {
    const hit = this.map.get(key);
    if (!hit) return;
    this.used -= hit.bytes;
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
    this.used = 0;
  }
}

const heads = new ByteLru<CachedHead>(CACHE_BYTES / 4);
const directories = new ByteLru<Directory>(CACHE_BYTES / 4);
const blocks = new ByteLru<string>(CACHE_BYTES / 2);

/** Forgets every cached header, directory and block (tests). */
export function clearIndexCache(): void {
  heads.clear();
  directories.clear();
  blocks.clear();
}

/** Bytes `[offset, offset + length)` of a cell file: from the first read, or one more read. */
async function readRange(
  bucket: IndexBucket,
  fileKey: string,
  cached: CachedHead,
  offset: number,
  length: number,
): Promise<Uint8Array | 'stale'> {
  if (offset + length <= cached.head.length) return cached.head.subarray(offset, offset + length);
  const obj = await bucket.get(fileKey, {
    range: { offset, length },
    onlyIf: { etagMatches: cached.etag },
  });
  if (!obj?.arrayBuffer) return 'stale';
  return new Uint8Array(await obj.arrayBuffer());
}

async function readDirectory(
  bucket: IndexBucket,
  fileKey: string,
  cached: CachedHead,
  group: string,
): Promise<Directory | null | 'stale'> {
  const ref = cached.header!.groups.get(group);
  if (!ref) return null;
  const cacheKey = `${fileKey}|${cached.etag}|${group}`;
  const hit = directories.get(cacheKey);
  if (hit) return hit;
  const bytes = await readRange(bucket, fileKey, cached, ref.offset, ref.bytes);
  if (bytes === 'stale') return 'stale';
  const dir = parseDirectory(bytes, cached.header!.size);
  directories.set(cacheKey, dir, ref.bytes * 3);
  return dir;
}

async function readHead(bucket: IndexBucket, key: string, now: number): Promise<CachedHead> {
  const cached = heads.get(key);
  if (cached && now - cached.at < HEADER_TTL_MS) return cached;
  const obj = await bucket.get(key, { range: { offset: 0, length: HEADER_READ_BYTES } });
  if (!obj || !obj.arrayBuffer) {
    const none: CachedHead = { header: null, etag: '', head: new Uint8Array(), at: now };
    heads.set(key, none, 64);
    return none;
  }
  let head = new Uint8Array(await obj.arrayBuffer());
  let parsed = parseHeader(head);
  if (typeof parsed === 'number') {
    // A group list longer than the first read (rare: many scripts' first letters): read on.
    const more = await bucket.get(key, {
      range: { offset: head.length, length: parsed - head.length },
      onlyIf: { etagMatches: obj.etag },
    });
    if (!more?.arrayBuffer) throw new Error('index file changed while reading');
    const rest = new Uint8Array(await more.arrayBuffer());
    const whole = new Uint8Array(head.length + rest.length);
    whole.set(head, 0);
    whole.set(rest, head.length);
    head = whole;
    parsed = parseHeader(head);
  }
  if (parsed === null || typeof parsed !== 'object') throw new Error('not an index file');
  const entry: CachedHead = { header: parsed, etag: obj.etag, head, at: now };
  heads.set(key, entry, head.length + parsed.groups.size * 64);
  return entry;
}

async function inflate(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

/** Reads and inflates the blocks `keys` (adjacent in the file), from the cache when it can. */
async function readBlocks(
  bucket: IndexBucket,
  fileKey: string,
  cached: CachedHead,
  dir: Directory,
  keys: string[],
): Promise<string[] | 'stale'> {
  const refs = keys.map((k) => ({ key: k, ref: dir.blocks.get(k)! }));
  const out: string[] = [];
  const missing = refs.filter(({ key }) => {
    const hit = blocks.get(`${fileKey}|${cached.etag}|${key}`);
    if (hit !== undefined) out.push(hit);
    return hit === undefined;
  });
  if (missing.length === 0) return out;

  const start = missing[0]!.ref.offset;
  const last = missing[missing.length - 1]!.ref;
  const end = last.offset + last.bytes;
  const span = await readRange(bucket, fileKey, cached, start, end - start);
  if (span === 'stale') return 'stale';
  for (const { key, ref } of missing) {
    const text = await inflate(span.subarray(ref.offset - start, ref.offset - start + ref.bytes));
    blocks.set(`${fileKey}|${cached.etag}|${key}`, text, text.length * 2);
    out.push(text);
  }
  return out;
}

// --- Matching and ranking -----------------------------------------------------------------------

/**
 * Whether `token` starts the name at word `i`: starts that word, or is that word and the ones
 * after it written together ("wholefoods" at `whole` in "whole foods market"), at least as far as
 * it goes.
 */
function startsAt(words: readonly string[], i: number, token: string): boolean {
  let rest = token;
  for (let j = i; j < words.length; j++) {
    const word = words[j]!;
    if (rest.length <= word.length) return word.startsWith(rest);
    if (!rest.startsWith(word)) return false;
    rest = rest.slice(word.length);
  }
  return false;
}

/**
 * How well a normalised name matches the query words (each must start a word of the name, or be
 * that word and the next ones written together): 1 for the whole name, 0.85 when the name starts
 * with the query, 0.7 when its first word starts with the first query word, 0.5 for words elsewhere
 * in the name, 0 when some query word starts no word of it. Stop words are left out on both sides.
 * Written together, "wholefoods" is the whole of "Whole Foods".
 */
export function textScore(tokens: readonly string[], norm: string): number {
  const raw = norm.split(' ').filter(Boolean);
  const words = raw.filter((w) => !STOP_WORDS.has(w));
  const all = words.length > 0 ? words : raw;
  // Written together, a name keeps its stop words: "barnesandnoble", "chickfila".
  const at = (i: number, t: string) => startsAt(all, i, t);
  const atRaw = (i: number, t: string) => startsAt(raw, i, t);
  for (const t of tokens) {
    if (!all.some((w, i) => w.startsWith(t) || at(i, t)) && !raw.some((_, i) => atRaw(i, t))) {
      return 0;
    }
  }
  const name = all.join(' ');
  const query = tokens.join(' ');
  if (name === query) return 1;
  const together = tokens.join('');
  if (
    (all.join('') === together && at(0, tokens[0]!)) ||
    (raw.join('') === together && atRaw(0, tokens[0]!))
  ) {
    return 1;
  }
  if (name.startsWith(query) || at(0, together) || atRaw(0, together)) return 0.85;
  if (at(0, tokens[0]!) || atRaw(0, tokens[0]!)) return 0.7;
  return 0.5;
}

/** Name match first, then nearness (a 3 km half-life), then Overture's confidence. */
export function rank(text: number, distanceM: number, confidence: number): number {
  return 0.55 * text + 0.35 / (1 + distanceM / 3000) + 0.1 * confidence;
}

/**
 * Added when the query names the place's kind: "library" should list the public library before the
 * bar called The Library Bar next door. Just more than the step from a word inside the name to a
 * name that starts with it (0.55 * 0.35), so a clearly nearer place, or an exact name, still wins.
 */
export const KIND_BONUS = 0.2;

/** Whether the query is (words of) the category: `library`, `pizza` for `pizza_restaurant`. */
function isKind(tokens: readonly string[], category: string): boolean {
  if (category === '') return false;
  const words = category.split('_');
  return tokens.every((t) => words.includes(t));
}

/** How many query words to weigh against each other (each costs a directory read). */
const WORDS_WEIGHED = 2;

/** The keys to read for a query word: all of them, or the first ones up to MAX_SPAN_BYTES. */
function spanOf(keys: string[], dir: Directory): string[] {
  let bytes = 0;
  const out: string[] = [];
  for (const k of keys) {
    bytes += dir.blocks.get(k)!.bytes;
    if (out.length > 0 && bytes > MAX_SPAN_BYTES) break;
    out.push(k);
  }
  return out;
}

async function searchCell(
  bucket: IndexBucket,
  fileKey: string,
  tokens: readonly string[],
  now: number,
): Promise<string[]> {
  // One-letter words are only indexed when a name has nothing longer, so they can only be
  // looked up when the query has nothing longer either. Longer words narrow more; weigh the two
  // longest by how many places their blocks hold.
  const long = tokens.filter((t) => t.length >= 2);
  const indexed = long.length > 0 ? long : tokens;
  const weighed = [...indexed].sort((a, b) => b.length - a.length).slice(0, WORDS_WEIGHED);
  for (let attempt = 0; attempt < 2; attempt++) {
    const cached = await readHead(bucket, fileKey, now);
    const header: CellHeader | null = cached.header;
    if (!header) return [];
    // Every word must match, so a word whose group is missing rules the cell out.
    if (indexed.some((t) => !header.groups.has(groupOf(t)))) return [];
    const dirs = await Promise.all(
      weighed.map((t) => readDirectory(bucket, fileKey, cached, groupOf(t))),
    );
    if (dirs.includes('stale')) {
      heads.delete(fileKey);
      continue;
    }
    let best: { dir: Directory; keys: string[]; joined: string[]; count: number } | null = null;
    for (let i = 0; i < weighed.length; i++) {
      const dir = dirs[i] as Directory | null;
      if (!dir) return [];
      const present = new Set(dir.keys);
      const keys = lookupKeys(weighed[i]!, present);
      // Only when the word finds no block of its own: it may be two words of a name written as one
      // ("wholefoods"), whose first word has a block of its own (`whole_`). Read the most specific
      // such block, and not one too big to read, so a word costs at most this one extra read.
      const joined =
        keys.length > 0
          ? []
          : joinedLookupKeys(weighed[i]!, present)
              .slice(-1)
              .filter((k) => dir.blocks.get(k)!.bytes <= MAX_SPAN_BYTES);
      if (keys.length === 0 && joined.length === 0) return [];
      const count = [...keys, ...joined].reduce((n, k) => n + dir.blocks.get(k)!.count, 0);
      if (!best || count < best.count) best = { dir, keys, joined, count };
    }
    if (!best) return [];
    const { dir } = best;
    const texts = await readBlocks(
      bucket,
      fileKey,
      cached,
      dir,
      best.keys.length > 0 ? spanOf(best.keys, dir) : best.joined,
    );
    if (texts !== 'stale') return texts;
    heads.delete(fileKey);
  }
  return [];
}

/** Whether `token` appears in `norm` with its spaces left out, without building that string. */
function joinedIncludes(norm: string, token: string): boolean {
  // A joined match starts at a word that the token starts with in full, followed by a space.
  const head = token.slice(0, 2);
  let at = norm.indexOf(head);
  while (at !== -1) {
    if (at === 0 || norm[at - 1] === ' ') {
      let i = at;
      let j = 0;
      while (j < token.length && i < norm.length) {
        if (norm[i] === ' ') {
          i++;
          continue;
        }
        if (norm[i] !== token[j]) break;
        i++;
        j++;
      }
      if (j === token.length) return true;
    }
    at = norm.indexOf(head, at + 1);
  }
  return false;
}

interface Candidate {
  id: string;
  line: string;
  text: number;
  distanceM: number;
  score: number;
}

/**
 * Scores one record line against the query from the fields it needs (name, point, confidence,
 * id), cut out of the line rather than decoding all of it. Null when it doesn't match or is too
 * far.
 */
function scoreLine(
  line: string,
  tokens: readonly string[],
  lat: number,
  lon: number,
): Candidate | null {
  const t0 = line.indexOf('\t');
  if (t0 <= 0) return null;
  const norm = line.slice(0, t0);
  // Cheap test first: every query word must start a word of the name, or, written together with
  // the next word, at least appear in it.
  const spaced = ` ${norm}`;
  for (const t of tokens) {
    if (!spaced.includes(` ${t}`) && !(t.length > MIN_JOINED_REST && joinedIncludes(norm, t))) {
      return null;
    }
  }
  const text = textScore(tokens, norm);
  if (text === 0) return null;
  const t1 = line.indexOf('\t', t0 + 1);
  const t2 = line.indexOf('\t', t1 + 1);
  const t3 = line.indexOf('\t', t2 + 1);
  const pLat = Number(line.slice(t1 + 1, t2));
  const pLon = Number(line.slice(t2 + 1, t3));
  if (!Number.isFinite(pLat) || !Number.isFinite(pLon) || t3 === -1) return null;
  const distanceM = distanceMeters(lat, lon, pLat, pLon);
  if (distanceM > MAX_DISTANCE_M) return null;
  // The last three fields: confidence, sources, id.
  const e2 = line.lastIndexOf('\t');
  const e1 = line.lastIndexOf('\t', e2 - 1);
  const e0 = line.lastIndexOf('\t', e1 - 1);
  const confidence = Number(line.slice(e0 + 1, e1)) || 0;
  const category = line.slice(t3 + 1, line.indexOf('\t', t3 + 1));
  return {
    id: line.slice(e2 + 1),
    line,
    text,
    distanceM,
    score: rank(text, distanceM, confidence) + (isKind(tokens, category) ? KIND_BONUS : 0),
  };
}

/**
 * Places whose name matches `text` within reach of the point, best first, at most
 * {@link MAX_RESULTS}. Throws when R2 fails, so the caller can answer "busy".
 */
export async function searchIndex(
  bucket: IndexBucket,
  prefix: string,
  text: string,
  lat: number,
  lon: number,
  now = Date.now(),
): Promise<IndexHit[]> {
  const tokens = queryTokens(text);
  if (tokens.length === 0) return [];
  const cells = cellsNear(lat, lon, SEARCH_RADIUS_M).slice(0, MAX_CELLS_PER_QUERY);
  const texts = await Promise.all(
    cells.map((c) => searchCell(bucket, `${prefix}${c}.srp`, tokens, now)),
  );
  // First pass: score each line from its name, point and confidence, without decoding it.
  const best = new Map<string, Candidate>();
  for (const block of texts.flat()) {
    let start = 0;
    while (start < block.length) {
      let end = block.indexOf('\n', start);
      if (end === -1) end = block.length;
      const line = block.slice(start, end);
      start = end + 1;
      const candidate = scoreLine(line, tokens, lat, lon);
      if (!candidate) continue;
      const seen = best.get(candidate.id);
      if (!seen || seen.score < candidate.score) best.set(candidate.id, candidate);
    }
  }
  // Second pass: decode only the ones returned.
  const top = [...best.values()].sort((a, b) => b.score - a.score).slice(0, MAX_RESULTS);
  const hits: IndexHit[] = [];
  for (const c of top) {
    const record = decodeRecord(c.line);
    if (!record) continue;
    hits.push({ record, distanceM: c.distanceM, text: c.text, score: c.score });
  }
  return hits;
}
