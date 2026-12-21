/** The Markdown job summary for a build: counts, cut-offs, sources and storage options. */

import type { BuildReport } from './build';
import type { D1Result } from './d1';

export interface SummaryExtras {
  release?: string;
  extractSeconds?: number;
  d1?: D1Result;
  /** Size of the extract (gzipped NDJSON). */
  ndjsonGzBytes?: number;
}

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;

/** R2 free tier (Cloudflare pricing page, Dec 2026). */
const R2_FREE_BYTES = 10 * 1000 ** 3;
/** D1 on the Workers Free plan: 500 MB a database, 10 databases, 100,000 rows written a day. */
const D1_FREE_DB_BYTES = 500 * 1000 ** 2;
const D1_FREE_ROWS_WRITTEN_PER_DAY = 100_000;

export function formatBytes(n: number): string {
  if (n < KB) return `${n} B`;
  if (n < MB) return `${(n / KB).toFixed(1)} KB`;
  if (n < GB) return `${(n / MB).toFixed(1)} MB`;
  return `${(n / GB).toFixed(2)} GB`;
}

function duration(seconds: number): string {
  const s = Math.round(seconds);
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
}

function n(v: number): string {
  return v.toLocaleString('en-US');
}

function pct(part: number, whole: number): string {
  return whole > 0 ? `${((100 * part) / whole).toFixed(1)}%` : '-';
}

function table(head: [string, string], rows: [string, string][]): string {
  return [
    `| ${head[0]} | ${head[1]} |`,
    '| --- | ---: |',
    ...rows.map(([a, b]) => `| ${a} | ${b} |`),
  ]
    .join('\n')
    .concat('\n');
}

function byCount(map: Record<string, number>): [string, string][] {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => [k, n(v)]);
}

export function formatSummary(r: BuildReport, extras: SummaryExtras = {}): string {
  const out: string[] = [];
  const release = extras.release ? ` ${extras.release}` : '';
  out.push(`## Business-search index (Overture Maps Places${release})\n`);

  const totals: [string, string][] = [
    ['US places read', n(r.rowsRead)],
    ['Places kept', n(r.kept)],
    ['Dropped: closed', n(r.dropped.closed)],
    [`Dropped: confidence below ${r.minConfidence}`, n(r.dropped.lowConfidence)],
    ['Dropped: no name', n(r.dropped.noName)],
    ['Dropped: bad point', n(r.dropped.badPoint)],
    ['With a phone number', `${n(r.withPhone)} (${pct(r.withPhone, r.kept)})`],
    ['With a website', `${n(r.withWebsite)} (${pct(r.withWebsite, r.kept)})`],
    [`Cells (${r.cellDeg}°, one R2 object each)`, n(r.cells)],
    ['Blocks', n(r.blocks)],
  ];
  if (extras.extractSeconds !== undefined) {
    totals.push(['Extract time (DuckDB)', duration(extras.extractSeconds)]);
  }
  totals.push(['Build time', duration(r.buildSeconds)]);
  out.push(table(['', ''], totals));

  out.push('### Storage\n');
  const storage: [string, string][] = [
    [
      'R2 cell files (chosen)',
      `${formatBytes(r.bytes)}, ${n(r.cells)} objects (${pct(r.bytes, R2_FREE_BYTES)} of the 10 GB free tier; a full upload is ${n(r.cells)} Class A operations of the 1M free a month)`,
    ],
    ['Records, one line each, uncompressed', formatBytes(r.recordBytes)],
    ['Blocks uncompressed (records repeat per name word)', formatBytes(r.rawBlockBytes)],
  ];
  if (extras.ndjsonGzBytes !== undefined) {
    storage.push(['Extract (NDJSON, gzip)', formatBytes(extras.ndjsonGzBytes)]);
  }
  if (extras.d1) {
    const d = extras.d1;
    const dbs = Math.ceil(d.estimatedBytes / D1_FREE_DB_BYTES);
    const days = Math.ceil(d.rowsWrittenAtLeast / D1_FREE_ROWS_WRITTEN_PER_DAY);
    storage.push([
      'D1 (SQLite + FTS5), estimated',
      `${formatBytes(d.estimatedBytes)} from every ${d.sampleEvery}th place (${formatBytes(d.sampleBytes)}): ${n(dbs)} free databases of 500 MB; loading writes at least ${n(d.rowsWrittenAtLeast)} rows, ${n(days)} days of the free 100,000 a day`,
    ]);
  }
  storage.push(['KV', 'not measured: the free plan stores 1 GB and writes 1,000 keys a day']);
  out.push(table(['Format', 'Size'], storage));

  out.push('### Query cost\n');
  const largest = r.largestCell;
  const block = r.largestBlock;
  out.push(
    table(
      ['', ''],
      [
        [
          'Largest cell',
          largest
            ? `${largest.id}: ${formatBytes(largest.bytes)}, ${n(largest.records)} places`
            : '-',
        ],
        [
          'Cell size, median / 95th percentile',
          `${formatBytes(r.cellBytesP50)} / ${formatBytes(r.cellBytesP95)}`,
        ],
        [
          'Largest block (one query reads one per cell)',
          block
            ? `${block.cell} \`${block.key}\`: ${formatBytes(block.bytes)} compressed, ${formatBytes(block.rawBytes)} raw, ${n(block.count)} places`
            : '-',
        ],
        ['Blocks over 64 KB raw', n(r.blocksOver64k)],
        [`Blocks cut to their likeliest places`, n(r.trimmedBlocks ?? 0)],
      ],
    ),
  );

  out.push('### Places kept at each confidence cut-off\n');
  out.push(
    table(
      ['Confidence at least', 'Places'],
      Object.entries(r.keptAtConfidence).map(([c, v]) => [c, n(v)]),
    ),
  );

  out.push('### Sources (for attribution)\n');
  out.push(table(['Dataset (besides Overture)', 'Places'], byCount(r.datasets)));
  out.push(table(['Licence', 'Places'], byCount(r.licenses)));

  out.push('### Places by state\n');
  out.push(table(['State', 'Places'], byCount(r.states)));
  return out.join('\n');
}
