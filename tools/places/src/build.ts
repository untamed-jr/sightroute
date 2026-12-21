/**
 * Builds the business-search index: one R2 object per cell, in the format described in
 * `workers/relay/src/placesFormat.ts`, plus `report.json` with counts and sizes for the job
 * summary.
 *
 * Input is the NDJSON that `scripts/extract.py` writes: every US place in an Overture release,
 * grouped by cell. The cut-offs are applied here, so the report can say what each one removed.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { constants as zlib, deflateRawSync } from 'node:zlib';
import {
  bucketKeysFor,
  CELL_DEG,
  cellId,
  encodeRecord,
  formatHeader,
  MAGIC,
  MAX_KEY_LENGTH,
  normalizeName,
  shortWebsite,
  SPLIT_RECORDS,
  type BlockEntry,
  type PlaceRecord,
} from '../../../workers/relay/src/placesFormat';

/**
 * Places below this Overture confidence are left out. Chosen from the 2026-12-16.0 release: the
 * 0.4 to 0.6 band is mostly the small local businesses testers could not find (salons, auto
 * shops, small offices, with a street address and phone number), while below 0.4 it turns into
 * home-based listings, stale social pages and mislabelled entries. 0.4 keeps about 90% of US
 * places. Confidence still counts in ranking, so a weak match never beats a strong one nearby.
 */
export const DEFAULT_MIN_CONFIDENCE = 0.4;

/** Cut-offs reported in the summary, to show what another choice would keep. */
export const REPORTED_CONFIDENCES = [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];

/**
 * A block that cannot be split further (a word shared by this many names in one cell, such as a
 * city's name) keeps only its likeliest places, by confidence. The others are still filed under
 * their other words, and the relay reads the rarest word of a query.
 */
export const MAX_BLOCK_RECORDS = 1500;

/** Alternate categories kept per place. */
const MAX_ALTERNATES = 3;

/** Overture's own dataset names, credited once for the whole index rather than per place. */
const OVERTURE_DATASETS = /^overture/i;

/** One line of the extract (see scripts/extract.py). */
export interface InputRow {
  id: string;
  name: string | null;
  lat: number;
  lon: number;
  category?: string | null;
  alternates?: string[] | null;
  street?: string | null;
  city?: string | null;
  region?: string | null;
  postcode?: string | null;
  phone?: string | null;
  website?: string | null;
  confidence?: number | null;
  operating_status?: string | null;
  datasets?: string[] | null;
  licenses?: string[] | null;
}

export interface BuildOptions {
  outDir: string;
  minConfidence?: number;
  /** Key prefix (and folder under `<outDir>/cells`). */
  prefix?: string;
  /** Called with each kept record, e.g. to fill the D1 size estimate. */
  onRecord?: (record: PlaceRecord, cell: string) => void;
}

export interface BlockStat {
  cell: string;
  key: string;
  bytes: number;
  rawBytes: number;
  count: number;
}

export interface BuildReport {
  format: string;
  cellDeg: number;
  prefix: string;
  minConfidence: number;
  rowsRead: number;
  kept: number;
  dropped: { closed: number; lowConfidence: number; noName: number; badPoint: number };
  /** Places that pass every other filter, counted at each confidence cut-off. */
  keptAtConfidence: Record<string, number>;
  states: Record<string, number>;
  /** Datasets other than Overture's own, by number of kept places that cite them. */
  datasets: Record<string, number>;
  /** Licences, by number of kept places that carry them. */
  licenses: Record<string, number>;
  withPhone: number;
  withWebsite: number;
  cells: number;
  blocks: number;
  /** Total bytes of every cell file: what R2 stores. */
  bytes: number;
  /** Bytes of the kept records, one line each, uncompressed and not duplicated. */
  recordBytes: number;
  /** Uncompressed bytes of every block (records repeat once per word key). */
  rawBlockBytes: number;
  largestCell: { id: string; bytes: number; records: number } | null;
  cellBytesP50: number;
  cellBytesP95: number;
  largestBlock: BlockStat | null;
  /** Blocks of more than 64 KB uncompressed: the ones a query takes longest to read. */
  blocksOver64k: number;
  /** Blocks cut to {@link MAX_BLOCK_RECORDS} places. */
  trimmedBlocks: number;
  buildSeconds: number;
}

function text(v: string | null | undefined): string {
  return typeof v === 'string' ? v.trim() : '';
}

function stateCode(region: string | null | undefined): string {
  const r = text(region).toUpperCase();
  const m = /^(?:US-)?([A-Z]{2})$/.exec(r);
  return m ? m[1]! : '';
}

function zip5(postcode: string | null | undefined): string {
  const m = /^(\d{5})/.exec(text(postcode));
  return m ? m[1]! : '';
}

/** The stored form of a place, or null when it has no usable name or point. */
export function toRecord(row: InputRow): PlaceRecord | null {
  const name = text(row.name);
  const norm = normalizeName(name);
  if (!name || !norm) return null;
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return null;
  if (Math.abs(row.lat) > 90 || Math.abs(row.lon) > 180) return null;
  const sources: string[] = [];
  for (const d of row.datasets ?? []) {
    const name = text(d);
    if (name && !OVERTURE_DATASETS.test(name) && !sources.includes(name)) sources.push(name);
  }
  return {
    id: text(row.id),
    name,
    norm,
    lat: row.lat,
    lon: row.lon,
    category: text(row.category),
    alternates: (row.alternates ?? []).map(text).filter(Boolean).slice(0, MAX_ALTERNATES),
    street: text(row.street),
    city: text(row.city),
    state: stateCode(row.region),
    postcode: zip5(row.postcode),
    phone: text(row.phone),
    website: shortWebsite(text(row.website)),
    confidence: typeof row.confidence === 'number' ? row.confidence : 0,
    sources,
  };
}

function isClosed(status: string | null | undefined): boolean {
  return status === 'permanently_closed' || status === 'temporarily_closed' || status === 'closed';
}

function bump(map: Record<string, number>, key: string, by = 1): void {
  map[key] = (map[key] ?? 0) + by;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

interface Pending {
  line: string;
  norm: string;
  confidence: number;
}

/** Writes one cell file; returns its size and block stats. */
async function writeCell(
  dir: string,
  id: string,
  records: Pending[],
): Promise<{ bytes: number; blocks: BlockStat[]; trimmed: number }> {
  // Buckets with too many records are split by the next letter, level by level.
  const split = new Set<string>();
  for (let level = 2; level < MAX_KEY_LENGTH; level++) {
    const counts = new Map<string, number>();
    for (const r of records) {
      for (const key of bucketKeysFor(r.norm, split)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let more = false;
    for (const [key, count] of counts) {
      if (count > SPLIT_RECORDS && key.length === level && !key.endsWith('_')) {
        split.add(key);
        more = true;
      }
    }
    if (!more) break;
  }
  const buckets = new Map<string, Pending[]>();
  for (const r of records) {
    for (const key of bucketKeysFor(r.norm, split)) {
      let members = buckets.get(key);
      if (!members) buckets.set(key, (members = []));
      members.push(r);
    }
  }
  let trimmed = 0;
  for (const [key, members] of buckets) {
    if (members.length <= MAX_BLOCK_RECORDS) continue;
    members.sort((a, b) => b.confidence - a.confidence);
    buckets.set(key, members.slice(0, MAX_BLOCK_RECORDS));
    trimmed++;
  }
  const keys = [...buckets.keys()].sort();
  const entries: BlockEntry[] = [];
  const bodies: Buffer[] = [];
  const stats: BlockStat[] = [];
  for (const key of keys) {
    const lines = buckets
      .get(key)!
      .map((r) => r.line)
      .sort();
    const raw = Buffer.from(lines.join('\n') + '\n', 'utf8');
    const body = deflateRawSync(raw, { level: zlib.Z_BEST_COMPRESSION });
    entries.push({ key, bytes: body.length, count: lines.length });
    bodies.push(body);
    stats.push({ cell: id, key, bytes: body.length, rawBytes: raw.length, count: lines.length });
  }
  const file = Buffer.concat([Buffer.from(formatHeader(entries), 'utf8'), ...bodies]);
  await writeFile(join(dir, `${id}.srp`), file);
  return { bytes: file.length, blocks: stats, trimmed };
}

/** Builds the index from extract lines, which must be grouped by cell. */
export async function buildIndex(
  lines: AsyncIterable<string>,
  options: BuildOptions,
): Promise<BuildReport> {
  const started = Date.now();
  const minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const prefix = options.prefix ?? 'v1/';
  const cellDir = join(options.outDir, 'cells', prefix);
  await mkdir(cellDir, { recursive: true });

  const report: BuildReport = {
    format: MAGIC,
    cellDeg: CELL_DEG,
    prefix,
    minConfidence,
    rowsRead: 0,
    kept: 0,
    dropped: { closed: 0, lowConfidence: 0, noName: 0, badPoint: 0 },
    keptAtConfidence: Object.fromEntries(REPORTED_CONFIDENCES.map((c) => [String(c), 0])),
    states: {},
    datasets: {},
    licenses: {},
    withPhone: 0,
    withWebsite: 0,
    cells: 0,
    blocks: 0,
    bytes: 0,
    recordBytes: 0,
    rawBlockBytes: 0,
    largestCell: null,
    cellBytesP50: 0,
    cellBytesP95: 0,
    largestBlock: null,
    blocksOver64k: 0,
    trimmedBlocks: 0,
    buildSeconds: 0,
  };

  const cellSizes: number[] = [];
  const done = new Set<string>();
  let current: string | null = null;
  let pending: Pending[] = [];

  const flush = async (): Promise<void> => {
    if (current === null || pending.length === 0) return;
    const { bytes, blocks, trimmed } = await writeCell(cellDir, current, pending);
    report.trimmedBlocks += trimmed;
    report.cells++;
    report.bytes += bytes;
    cellSizes.push(bytes);
    if (!report.largestCell || bytes > report.largestCell.bytes) {
      report.largestCell = { id: current, bytes, records: pending.length };
    }
    for (const b of blocks) {
      report.blocks++;
      report.rawBlockBytes += b.rawBytes;
      if (b.rawBytes > 64 * 1024) report.blocksOver64k++;
      if (!report.largestBlock || b.rawBytes > report.largestBlock.rawBytes)
        report.largestBlock = b;
    }
    pending = [];
  };

  for await (const line of lines) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as InputRow;
    report.rowsRead++;
    if (isClosed(row.operating_status)) {
      report.dropped.closed++;
      continue;
    }
    if (!text(row.name) || !normalizeName(text(row.name))) {
      report.dropped.noName++;
      continue;
    }
    const record = toRecord(row);
    if (!record) {
      report.dropped.badPoint++;
      continue;
    }
    for (const c of REPORTED_CONFIDENCES) {
      if (record.confidence >= c) bump(report.keptAtConfidence, String(c));
    }
    if (record.confidence < minConfidence) {
      report.dropped.lowConfidence++;
      continue;
    }

    const cell = cellId(record.lat, record.lon);
    if (cell !== current) {
      await flush();
      if (done.has(cell)) {
        throw new Error(`Input must be sorted by cell: ${cell} appears twice (scripts/extract.py)`);
      }
      done.add(cell);
      current = cell;
    }
    const encoded = encodeRecord(record);
    pending.push({ line: encoded, norm: record.norm, confidence: record.confidence });
    options.onRecord?.(record, cell);

    report.kept++;
    report.recordBytes += Buffer.byteLength(encoded) + 1;
    if (record.state) bump(report.states, record.state);
    if (record.phone) report.withPhone++;
    if (record.website) report.withWebsite++;
    for (const d of record.sources) bump(report.datasets, d);
    for (const l of new Set((row.licenses ?? []).map(text).filter(Boolean))) {
      bump(report.licenses, l);
    }
  }
  await flush();

  cellSizes.sort((a, b) => a - b);
  report.cellBytesP50 = percentile(cellSizes, 0.5);
  report.cellBytesP95 = percentile(cellSizes, 0.95);
  report.buildSeconds = Math.round((Date.now() - started) / 100) / 10;
  await writeFile(join(options.outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}
