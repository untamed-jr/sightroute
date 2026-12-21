import type { BuildStats } from './build';
import { ROAD_CLASSES } from './format';
import { MAXSPEED_FORMS } from './maxspeed';

/** What the CLI writes to <state>.stats.json. */
export interface StateReport extends BuildStats {
  inputPbfBytes: number | null;
  gzipBytes: number;
  brotliBytes: number;
}

export function formatBytes(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return 'n/a';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function pct(part: number, whole: number): string {
  return whole > 0 ? `${((100 * part) / whole).toFixed(1)}%` : 'n/a';
}

function km(m: number): string {
  return Math.round(m / 1000).toLocaleString('en-US');
}

/** Groups motorway+motorway_link etc. for a readable coverage column. */
const COVERAGE_GROUPS: Array<[string, string[]]> = [
  ['motorway', ['motorway', 'motorway_link']],
  ['trunk', ['trunk', 'trunk_link']],
  ['primary', ['primary', 'primary_link']],
  ['secondary', ['secondary', 'secondary_link']],
  ['tertiary', ['tertiary', 'tertiary_link']],
  ['unclassified', ['unclassified']],
  ['residential', ['residential', 'living_street']],
  ['service', ['service']],
];

function groupCoverage(r: StateReport, members: string[]): { len: number; withLimit: number } {
  let len = 0;
  let withLimit = 0;
  for (const m of members) {
    const c = r.coverage[m as keyof StateReport['coverage']];
    if (!c) continue;
    len += c.lengthM;
    withLimit += c.withLimitM;
  }
  return { len, withLimit };
}

export interface UsEstimate {
  method: string;
  sampledPbfBytes: number;
  usPbfBytes: number;
  scale: number;
  rawBytes: number;
  gzipBytes: number;
  brotliBytes: number;
  keptRoads: number;
}

/** Scales the sampled states' totals by the US extract's size over theirs. */
export function estimateUs(reports: StateReport[], usPbfBytes: number | null): UsEstimate | null {
  const withPbf = reports.filter((r) => r.inputPbfBytes !== null && r.inputPbfBytes > 0);
  if (usPbfBytes === null || usPbfBytes <= 0 || withPbf.length === 0) return null;
  const sampled = withPbf.reduce((s, r) => s + (r.inputPbfBytes as number), 0);
  const scale = usPbfBytes / sampled;
  const sum = (f: (r: StateReport) => number) => withPbf.reduce((s, r) => s + f(r), 0) * scale;
  return {
    method: 'sum over sampled states × (us-latest.osm.pbf size ÷ their .pbf sizes)',
    sampledPbfBytes: sampled,
    usPbfBytes,
    scale,
    rawBytes: sum((r) => r.pack.rawBytes),
    gzipBytes: sum((r) => r.gzipBytes),
    brotliBytes: sum((r) => r.brotliBytes),
    keptRoads: sum((r) => r.ways.kept),
  };
}

/** Markdown for the workflow's job summary. */
export function formatSummary(reports: StateReport[], usPbfBytes: number | null): string {
  const out: string[] = [];
  out.push('## Speed-limit packs', '');
  out.push(
    '| State | Input .pbf | Ways read | Kept roads | Raw pack | gzip -9 | Brotli 11 | gzip ÷ pbf | Tiles | Points: read → simplified → written |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  for (const r of reports) {
    out.push(
      `| ${r.state} | ${formatBytes(r.inputPbfBytes)} | ${r.ways.read.toLocaleString('en-US')} | ${r.ways.kept.toLocaleString('en-US')} | ${formatBytes(r.pack.rawBytes)} | ${formatBytes(r.gzipBytes)} | ${formatBytes(r.brotliBytes)} | ${r.inputPbfBytes ? pct(r.gzipBytes, r.inputPbfBytes) : 'n/a'} | ${r.pack.tiles.toLocaleString('en-US')} | ${r.pack.pointsBeforeSimplify.toLocaleString('en-US')} → ${r.pack.pointsSimplified.toLocaleString('en-US')} → ${r.pack.points.toLocaleString('en-US')} |`,
    );
  }

  out.push('', '### Coverage: share of road length with a maxspeed', '');
  out.push(
    `| State | ${COVERAGE_GROUPS.map(([g]) => g).join(' | ')} |`,
    `| --- | ${COVERAGE_GROUPS.map(() => '---:').join(' | ')} |`,
  );
  for (const r of reports) {
    const cells = COVERAGE_GROUPS.map(([, members]) => {
      const { len, withLimit } = groupCoverage(r, members);
      return `${pct(withLimit, len)} of ${km(len)} km`;
    });
    out.push(`| ${r.state} | ${cells.join(' | ')} |`);
  }

  out.push('', '### How maxspeed is written (tag values, incl. :forward / :backward)', '');
  out.push(
    `| State | ${MAXSPEED_FORMS.join(' | ')} | directional ways | unit assumed |`,
    `| --- | ${MAXSPEED_FORMS.map(() => '---:').join(' | ')} | ---: | ---: |`,
  );
  for (const r of reports) {
    out.push(
      `| ${r.state} | ${MAXSPEED_FORMS.map((f) => r.forms[f].toLocaleString('en-US')).join(' | ')} | ${r.ways.directional.toLocaleString('en-US')} | ${r.ways.unitAssumed.toLocaleString('en-US')} |`,
    );
  }
  const samples = reports.flatMap((r) =>
    Object.entries(r.formSamples).map(
      ([form, values]) => `- ${r.state} ${form}: ${values.map((v) => `\`${v}\``).join(', ')}`,
    ),
  );
  if (samples.length)
    out.push('', '<details><summary>Sample values</summary>', '', ...samples, '', '</details>');

  out.push('', '### Whole-US estimate', '');
  const withPbf = reports.filter((r) => r.inputPbfBytes);
  const sampledPbf = withPbf.reduce((s, r) => s + (r.inputPbfBytes as number), 0);
  if (sampledPbf > 0) {
    const perGb = (f: (r: StateReport) => number) =>
      formatBytes((withPbf.reduce((s, r) => s + f(r), 0) / sampledPbf) * 1024 ** 3);
    out.push(
      `Per GB of input .pbf (sampled states): raw ${perGb((r) => r.pack.rawBytes)}, gzip ${perGb((r) => r.gzipBytes)}, Brotli ${perGb((r) => r.brotliBytes)}.`,
      '',
    );
  }
  const est = estimateUs(reports, usPbfBytes);
  if (!est) {
    out.push(
      'us-latest.osm.pbf size unavailable, so no whole-US total; scale the per-GB rates by hand.',
    );
  } else {
    out.push(
      `Sampled states' .pbf: ${formatBytes(est.sampledPbfBytes)}; us-latest.osm.pbf: ${formatBytes(est.usPbfBytes)} (×${est.scale.toFixed(2)}).`,
      '',
      `- Raw: **${formatBytes(est.rawBytes)}**`,
      `- gzip -9: **${formatBytes(est.gzipBytes)}**`,
      `- Brotli 11: **${formatBytes(est.brotliBytes)}**`,
      `- Roads with a limit: **${Math.round(est.keptRoads).toLocaleString('en-US')}**`,
      '',
      `Method: ${est.method}. Rough: tagging density varies a lot by state.`,
    );
  }
  out.push('', `Classes packed: ${ROAD_CLASSES.join(', ')}.`);
  return out.join('\n') + '\n';
}
