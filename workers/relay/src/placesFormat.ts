/**
 * The business-search index format (Overture Maps Places, self-hosted in R2). Shared by the
 * builder (`tools/places`, which writes it) and the relay (`placesIndex.ts`, which reads it), so
 * both normalise names, pick cells and pick bucket keys the same way.
 *
 * The US is cut into {@link CELL_DEG}° cells. Each cell is one R2 object, `<prefix><cellId>.srp`:
 *
 *     SRP1\t<header bytes>\n
 *     <group>\t<offset>\t<bytes>\n                    one line per group, sorted
 *     \n                                              a blank line ends the group list
 *     <key>\t<offset>\t<bytes>\t<records>\n           each group's directory, in group order
 *     <block><block>...                               deflate-raw, sorted by key
 *
 * A group is the first two characters of its keys (`jo` for `jo`, `jo_`, `joe`, `joes`; `w_`
 * for the one-letter word `w`). The group list gives where each group's directory sits, from the
 * start of the file; a directory line gives where its block sits, counted from the end of the
 * header. A dense city cell has tens of thousands of blocks, so a query reads the short group list
 * and then only its group's directory, never the whole of it.
 *
 * A block holds the records with a name word starting with its key: the first two letters
 * (`jo`), or, where that would hold more than {@link SPLIT_RECORDS}, one letter more, as often as
 * needed (`joe`, `joes`), with `_` closing a word that ends there (`jo_` is the word `jo`). A
 * record sits in one block per distinct key of its name, so a query reads the header, then one
 * ranged read per cell. Each record is one tab-separated line (`encodeRecord`).
 */

/** Cell size in degrees. 0.5° is about 55 km north-south and 43 km east-west at 40°N. */
export const CELL_DEG = 0.5;

/** File format marker, the first line of every cell file. */
export const MAGIC = 'SRP1';

/**
 * A bucket with more records than this is split by the next letter, so no block a query reads
 * is much over about 80 KB uncompressed.
 */
export const SPLIT_RECORDS = 400;

/** Keys stop growing at this length, however many records share them. */
export const MAX_KEY_LENGTH = 8;

/** Words that say nothing about which place is meant. Never indexed, never required. */
export const STOP_WORDS: ReadonlySet<string> = new Set([
  'the',
  'and',
  'of',
  'a',
  'an',
  'at',
  'in',
  'on',
  'for',
  'el',
  'la',
  'los',
  'las',
  'de',
  'del',
  'y',
]);

const APOSTROPHES = /['\u2018\u2019\u02bc\u0060\u00b4]/g;
const COMBINING_MARKS = /\p{M}+/gu;
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

/**
 * The search form of a name: lower case, accents folded, `&` spelled `and`, apostrophes joined
 * (`Joe's` is `joes`), every other run of punctuation or space one space.
 */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' and ')
    .replace(APOSTROPHES, '')
    .replace(NOT_WORD, ' ')
    .trim();
}

/** The words a query must match, stop words dropped (unless that would leave none). */
export function queryTokens(text: string): string[] {
  const words = normalizeName(text).split(' ').filter(Boolean);
  const kept = words.filter((w) => !STOP_WORDS.has(w));
  return kept.length > 0 ? kept : words;
}

// --- Cells --------------------------------------------------------------------------------------

/** The cell holding a point: `<row>_<col>`, counted from 90°S and 180°W. */
export function cellId(lat: number, lon: number): string {
  const row = Math.floor((lat + 90) / CELL_DEG);
  const col = Math.floor((lon + 180) / CELL_DEG);
  return `${row}_${col}`;
}

export interface CellBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function cellBounds(id: string): CellBounds {
  const [row, col] = id.split('_').map(Number) as [number, number];
  const south = row * CELL_DEG - 90;
  const west = col * CELL_DEG - 180;
  return { south, west, north: south + CELL_DEG, east: west + CELL_DEG };
}

const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * The cells with any part within `radiusM` of the point, nearest first (the point's own cell
 * first).
 */
export function cellsNear(lat: number, lon: number, radiusM: number): string[] {
  const dLat = radiusM / (EARTH_RADIUS_M * RAD);
  const dLon = dLat / Math.max(0.01, Math.cos(lat * RAD));
  const rows = [Math.floor((lat - dLat + 90) / CELL_DEG), Math.floor((lat + dLat + 90) / CELL_DEG)];
  const cols = [
    Math.floor((lon - dLon + 180) / CELL_DEG),
    Math.floor((lon + dLon + 180) / CELL_DEG),
  ];
  const out: { id: string; d: number }[] = [];
  for (let r = rows[0]!; r <= rows[1]!; r++) {
    for (let c = cols[0]!; c <= cols[1]!; c++) {
      const id = `${r}_${c}`;
      const b = cellBounds(id);
      const nearLat = Math.min(Math.max(lat, b.south), b.north);
      const nearLon = Math.min(Math.max(lon, b.west), b.east);
      const d = distanceMeters(lat, lon, nearLat, nearLon);
      if (d <= radiusM) out.push({ id, d });
    }
  }
  return out.sort((a, b) => a.d - b.d).map((c) => c.id);
}

// --- Bucket keys --------------------------------------------------------------------------------

/** The block key for one word, given the prefixes that are split by their next letter. */
export function keyFor(word: string, split: ReadonlySet<string>): string {
  if (word.length < 2) return `${word}_`;
  let key = word.slice(0, 2);
  while (split.has(key)) {
    if (word.length <= key.length) return `${word}_`;
    key = word.slice(0, key.length + 1);
  }
  return key;
}

/** The words of a normalised name that are indexed: no stop words, one-letter words only alone. */
export function indexedWords(norm: string): string[] {
  const words = norm.split(' ').filter((w) => w && !STOP_WORDS.has(w));
  const long = words.filter((w) => w.length >= 2);
  return long.length > 0 ? long : words;
}

/** The distinct block keys a normalised name is filed under, one per indexed word. */
export function bucketKeysFor(norm: string, split: ReadonlySet<string> = new Set()): string[] {
  const keys: string[] = [];
  for (const word of indexedWords(norm)) {
    const key = keyFor(word, split);
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

/**
 * The keys to read in a cell whose header lists `keys`, to find names with a word starting with
 * `token`. When the token ends where the buckets are split further, every bucket below it is read
 * (they sit next to each other in the file, so it is still one ranged read).
 */
export function lookupKeys(token: string, keys: ReadonlySet<string>): string[] {
  if (token.length < 2) return keys.has(`${token}_`) ? [`${token}_`] : [];
  for (let length = 2; ; length++) {
    const prefix = token.slice(0, length);
    if (keys.has(prefix)) return [prefix];
    const below = [...keys].filter((k) => k.startsWith(prefix));
    if (below.length === 0) return [];
    if (token.length <= length) return below.sort();
  }
}

/** A word written together with the next one must leave at least this much for that word. */
export const MIN_JOINED_REST = 2;

/**
 * The extra keys to read for a query word that may be two words of a name written as one
 * ("wholefoods" for "Whole Foods"): the whole-word blocks (`whole_`) of the word's prefixes.
 * {@link lookupKeys} already reaches the names whose first word sits in a block keyed by a prefix
 * of the query word; a whole-word block is the one it misses. At most one set lookup per prefix.
 */
export function joinedLookupKeys(token: string, keys: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const longest = Math.min(MAX_KEY_LENGTH, token.length - MIN_JOINED_REST);
  for (let length = 2; length <= longest; length++) {
    const key = `${token.slice(0, length)}_`;
    if (keys.has(key)) out.push(key);
  }
  return out;
}

// --- Ids and links ------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const COMPACT = /^~[A-Za-z0-9_-]{22}$/;
const HEX = '0123456789abcdef';

/** An Overture (GERS) UUID as `~` and 22 base64url characters; any other id as it is. */
export function compactId(id: string): string {
  if (!UUID.test(id)) return id;
  const hex = id.replace(/-/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < 32; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
  let out = '~';
  for (let i = 0; i < 16; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < 16) out += B64[(n >> 6) & 63]!;
    if (i + 2 < 16) out += B64[n & 63]!;
  }
  return out;
}

/** The inverse of {@link compactId}. */
export function expandId(stored: string): string {
  if (!COMPACT.test(stored)) return stored;
  let hex = '';
  let bits = 0;
  let count = 0;
  for (let i = 1; i < stored.length; i++) {
    bits = (bits << 6) | B64.indexOf(stored[i]!);
    count += 6;
    while (count >= 4 && hex.length < 32) {
      count -= 4;
      hex += HEX[(bits >> count) & 15];
    }
    bits &= (1 << count) - 1;
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A website without its query string, fragment or trailing slash; empty unless http(s). */
export function shortWebsite(url: string): string {
  const m = /^(https?:\/\/[^?#\s]+)/i.exec(url.trim());
  return m ? m[1]!.replace(/\/+$/, '') : '';
}

// --- Records ------------------------------------------------------------------------------------

/** One place, as stored. Empty strings and lists stand for "not known". */
export interface PlaceRecord {
  /** Overture (GERS) id. */
  id: string;
  name: string;
  /** `normalizeName(name)`, stored so the relay doesn't redo it per query. */
  norm: string;
  lat: number;
  lon: number;
  /** Overture's primary category, e.g. `mexican_restaurant`. */
  category: string;
  /** Up to three alternate categories. */
  alternates: string[];
  street: string;
  city: string;
  /** Two-letter state code. */
  state: string;
  postcode: string;
  phone: string;
  website: string;
  /** Overture's confidence that the place exists, 0 to 1. */
  confidence: number;
  /** The datasets Overture merged it from (for attribution), e.g. `meta`, `Foursquare`. */
  sources: string[];
}

const FIELD_COUNT = 15;

function clean(v: string): string {
  return v.replace(/[\t\r\n]+/g, ' ').trim();
}

function list(values: readonly string[]): string {
  return values
    .map((v) => clean(v).replace(/,/g, ' '))
    .filter(Boolean)
    .join(',');
}

function round(v: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

/** One record as one line (no newline): tab-separated, tabs and newlines in values made spaces. */
export function encodeRecord(r: PlaceRecord): string {
  return [
    clean(r.norm),
    clean(r.name),
    String(round(r.lat, 5)),
    String(round(r.lon, 5)),
    clean(r.category),
    list(r.alternates),
    clean(r.street),
    clean(r.city),
    clean(r.state),
    clean(r.postcode),
    clean(r.phone),
    clean(r.website),
    String(round(r.confidence, 2)),
    list(r.sources),
    compactId(clean(r.id)),
  ].join('\t');
}

function splitList(v: string): string[] {
  return v === '' ? [] : v.split(',');
}

/**
 * A line back into a record, or null when it is not one. The id stays in its stored form (see
 * {@link compactId}); {@link expandId} gives the Overture id back.
 */
export function decodeRecord(line: string): PlaceRecord | null {
  const f = line.split('\t');
  if (f.length !== FIELD_COUNT) return null;
  const lat = Number(f[2]);
  const lon = Number(f[3]);
  const confidence = Number(f[12]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || f[2] === '' || f[3] === '') return null;
  return {
    norm: f[0]!,
    name: f[1]!,
    lat,
    lon,
    category: f[4]!,
    alternates: splitList(f[5]!),
    street: f[6]!,
    city: f[7]!,
    state: f[8]!,
    postcode: f[9]!,
    phone: f[10]!,
    website: f[11]!,
    confidence: Number.isFinite(confidence) ? confidence : 0,
    sources: splitList(f[13]!),
    id: f[14]!,
  };
}

// --- Header -------------------------------------------------------------------------------------

export interface BlockEntry {
  key: string;
  /** Compressed size. */
  bytes: number;
  /** Records in the block. */
  count: number;
}

export interface BlockRef {
  /** From the start of the file. */
  offset: number;
  bytes: number;
  count: number;
}

export interface GroupRef {
  /** Where the group's directory sits, from the start of the file. */
  offset: number;
  bytes: number;
}

export interface CellHeader {
  /** Bytes of the whole header (group list and directories); the first block starts here. */
  size: number;
  groups: Map<string, GroupRef>;
}

export interface Directory {
  /** In file order (sorted). */
  keys: string[];
  blocks: Map<string, BlockRef>;
}

/** The group a key or query word belongs to: its first two characters, `w_` for a lone letter. */
export function groupOf(keyOrWord: string): string {
  return keyOrWord.length < 2 ? `${keyOrWord}_` : keyOrWord.slice(0, 2);
}

const utf8 = (text: string): number => new TextEncoder().encode(text).length;

/** The header text for blocks written in this order (sorted by key). */
export function formatHeader(blocks: readonly BlockEntry[]): string {
  const dirs = new Map<string, string>();
  let offset = 0;
  for (const b of blocks) {
    const group = groupOf(b.key);
    dirs.set(group, `${dirs.get(group) ?? ''}${b.key}\t${offset}\t${b.bytes}\t${b.count}\n`);
    offset += b.bytes;
  }
  const dirText = [...dirs.values()].join('');
  // Group offsets count from the start of the file, so they depend on the length of the group
  // list itself, which depends on them: settle it by trying until it stops changing.
  let start = 0;
  for (;;) {
    let at = 0;
    let list = '';
    for (const [group, text] of dirs) {
      list += `${group}\t${start + at}\t${utf8(text)}\n`;
      at += utf8(text);
    }
    const body = `${list}\n`;
    let size = 0;
    for (let digits = 1; digits < 12; digits++) {
      size = MAGIC.length + 2 + digits + utf8(body) + utf8(dirText);
      if (String(size).length === digits) break;
    }
    const first = `${MAGIC}\t${size}\n`;
    const next = utf8(first) + utf8(body);
    if (next === start) return `${first}${body}${dirText}`;
    start = next;
  }
}

/**
 * Reads the group list from the first bytes of a cell file. A number when the list goes on past
 * the bytes given (read at least that many), `'partial'` when not even the first line is there,
 * null when the bytes are not a cell file.
 */
export function parseHeader(bytes: Uint8Array): CellHeader | number | null | 'partial' {
  const prefix = `${MAGIC}\t`;
  for (let i = 0; i < Math.min(prefix.length, bytes.length); i++) {
    if (bytes[i] !== prefix.charCodeAt(i)) return null;
  }
  const firstEnd = bytes.indexOf(10);
  if (firstEnd === -1) return bytes.length < prefix.length + 12 ? 'partial' : null;
  const size = Number(new TextDecoder().decode(bytes.subarray(prefix.length, firstEnd)));
  if (!Number.isInteger(size) || size <= firstEnd) return null;
  const groups = new Map<string, GroupRef>();
  // The group list ends at the first blank line.
  let end = -1;
  for (let i = firstEnd + 1; i < bytes.length; i++) {
    if (bytes[i] === 10 && (i === firstEnd + 1 || bytes[i - 1] === 10)) {
      end = i;
      break;
    }
  }
  if (end === -1) return Math.min(size, Math.max(bytes.length * 2, bytes.length + 4096));
  const text = new TextDecoder().decode(bytes.subarray(firstEnd + 1, end));
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [group, o, b] = line.split('\t');
    const offset = Number(o);
    const length = Number(b);
    if (!group || !Number.isInteger(offset) || !Number.isInteger(length)) return null;
    groups.set(group, { offset, bytes: length });
  }
  return { size, groups };
}

/** One group's directory lines, block offsets made absolute with the header `size`. */
export function parseDirectory(bytes: Uint8Array, size: number): Directory {
  const keys: string[] = [];
  const blocks = new Map<string, BlockRef>();
  for (const line of new TextDecoder().decode(bytes).split('\n')) {
    if (!line) continue;
    const [key, o, b, c] = line.split('\t');
    const offset = Number(o);
    const length = Number(b);
    const count = Number(c);
    if (
      !key ||
      !Number.isInteger(offset) ||
      !Number.isInteger(length) ||
      !Number.isInteger(count)
    ) {
      continue;
    }
    keys.push(key);
    blocks.set(key, { offset: size + offset, bytes: length, count });
  }
  return { keys, blocks };
}
