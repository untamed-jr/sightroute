import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { brotliCompressSync, constants as zlib, gzipSync } from 'node:zlib';
import { buildPack } from './build';
import { fetchState, nodeFetchDeps, OSMIUM_FILTER } from './fetch';
import { buildManifest, mergeManifest, type BuiltPack } from './manifest';
import { US_STATES } from './states';
import { formatBytes, formatSummary, type StateReport } from './summary';

export const USAGE = `Usage:
  npm run build -w tools/speed-limits -- build --state <name> --out <dir> (--pbf <file> | --input <file|->)
  npm run build -w tools/speed-limits -- summary --dir <dir> [--us-pbf-bytes <n>]
  npm run build -w tools/speed-limits -- manifest --dir <dir> --version <YYYY-MM-DD> [--require-all] [--previous <file>]
  npm run build -w tools/speed-limits -- fetch --state <name> --out <file.osm.pbf> --cache <dir>

build    Builds <dir>/<state>.srsl (raw), <state>.srsl.gz and <state>.stats.json.
         --pbf <file>        OSM extract; runs osmium tags-filter + export (osmium-tool must be installed)
         --input <file|->    GeoJSON-seq already exported by osmium ("-" for stdin)
         --pbf-bytes <n>     Size of the source .pbf for the stats (default: size of --pbf)
         --tolerance <m>     Simplification tolerance in metres (default 5)
summary  Prints a Markdown summary of every *.stats.json in <dir>, with a whole-US estimate
         when --us-pbf-bytes (size of us-latest.osm.pbf) is given.
manifest Writes <dir>/manifest.json for every <state>.srsl (+ .srsl.gz) in <dir>: sizes, the raw
         SHA-256, bbox and format. --require-all fails unless all 50 states and DC are there.
         --previous <file>   The manifest now in the bucket: states not built in <dir> keep
                             their entry from it (a missing file counts as no previous manifest).
fetch    Downloads the state's OSM extract to <file>: Geofabrik, then openstreetmap.fr's state
         extract, then a padded-bbox cut of openstreetmap.fr's region (see src/sources.ts).
         <dir> is kept for the whole run (region downloads, Geofabrik failure count). Prints
         "<state><TAB><source>" on success.

Relative paths resolve against the directory npm was run from.`;

export { OSMIUM_FILTER };

function waitFor(child: ReturnType<typeof spawn>, what: string): Promise<void> {
  return new Promise((res, rej) => {
    child.on('error', rej);
    child.on('close', (code) =>
      code === 0 ? res() : rej(new Error(`${what} exited with code ${code}`)),
    );
  });
}

async function* linesOf(stream: Readable): AsyncGenerator<string> {
  yield* createInterface({ input: stream, crlfDelay: Infinity });
}

/** Filters the extract to our road classes, then streams GeoJSON-seq out of osmium export. */
async function* osmiumLines(pbf: string): AsyncGenerator<string> {
  const dir = await mkdtemp(join(tmpdir(), 'speed-limits-'));
  const filtered = join(dir, 'roads.osm.pbf');
  try {
    const filter = spawn(
      'osmium',
      ['tags-filter', pbf, OSMIUM_FILTER, '-o', filtered, '--overwrite'],
      {
        stdio: ['ignore', 'inherit', 'inherit'],
      },
    );
    await waitFor(filter, 'osmium tags-filter');
    const exp = spawn(
      'osmium',
      [
        'export',
        filtered,
        '-f',
        'geojsonseq',
        '--geometry-types=linestring',
        '-x',
        'print_record_separator=false',
        '-a',
        'id',
        '-o',
        '-',
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const done = waitFor(exp, 'osmium export');
    done.catch(() => {}); // Awaited below; this only stops an early failure being "unhandled".
    yield* linesOf(exp.stdout as Readable);
    await done;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function runBuild(args: string[], cwd: string): Promise<StateReport> {
  const { values } = parseArgs({
    args,
    options: {
      state: { type: 'string' },
      out: { type: 'string' },
      pbf: { type: 'string' },
      input: { type: 'string' },
      'pbf-bytes': { type: 'string' },
      tolerance: { type: 'string' },
    },
  });
  if (!values.state || !values.out || (!values.pbf && !values.input)) throw new Error(USAGE);
  if (!/^[a-z0-9-]+$/.test(values.state))
    throw new Error('--state must be lowercase letters, digits and -');
  const outDir = resolve(cwd, values.out);
  await mkdir(outDir, { recursive: true });

  let lines: AsyncIterable<string>;
  let pbfBytes = values['pbf-bytes'] ? Number(values['pbf-bytes']) : null;
  if (values.pbf) {
    const pbf = resolve(cwd, values.pbf);
    pbfBytes ??= (await stat(pbf)).size;
    lines = osmiumLines(pbf);
  } else {
    const input = values.input as string;
    lines = linesOf(input === '-' ? process.stdin : createReadStream(resolve(cwd, input)));
  }

  const started = Date.now();
  const { bytes, stats } = await buildPack(lines, {
    state: values.state,
    toleranceM: values.tolerance ? Number(values.tolerance) : 5,
  });
  const gz = gzipSync(bytes, { level: 9 });
  const br = brotliCompressSync(bytes, {
    params: {
      [zlib.BROTLI_PARAM_QUALITY]: 11,
      [zlib.BROTLI_PARAM_LGWIN]: 24,
      [zlib.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
  const report: StateReport = {
    ...stats,
    inputPbfBytes: pbfBytes,
    gzipBytes: gz.length,
    brotliBytes: br.length,
  };
  const base = join(outDir, values.state);
  await writeFile(`${base}.srsl`, bytes);
  await writeFile(`${base}.srsl.gz`, gz);
  await writeFile(`${base}.stats.json`, JSON.stringify(report, null, 2) + '\n');
  console.log(
    `${values.state}: ${stats.ways.read} ways read, ${stats.ways.kept} kept; ` +
      `raw ${formatBytes(bytes.length)}, gzip ${formatBytes(gz.length)}, brotli ${formatBytes(br.length)} ` +
      `(${((Date.now() - started) / 1000).toFixed(0)} s)`,
  );
  return report;
}

export async function runSummary(args: string[], cwd: string): Promise<string> {
  const { values } = parseArgs({
    args,
    options: { dir: { type: 'string' }, 'us-pbf-bytes': { type: 'string' } },
  });
  if (!values.dir) throw new Error(USAGE);
  const dir = resolve(cwd, values.dir);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.stats.json')).sort();
  const reports = await Promise.all(
    files.map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf8')) as StateReport),
  );
  const us = Number(values['us-pbf-bytes']);
  return formatSummary(reports, Number.isFinite(us) && us > 0 ? us : null);
}

export async function runManifest(args: string[], cwd: string): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      dir: { type: 'string' },
      version: { type: 'string' },
      'require-all': { type: 'boolean' },
      previous: { type: 'string' },
    },
  });
  if (!values.dir || !values.version) throw new Error(USAGE);
  const dir = resolve(cwd, values.dir);
  const slugs = (await readdir(dir))
    .filter((f) => f.endsWith('.srsl'))
    .map((f) => f.slice(0, -'.srsl'.length))
    .sort();
  if (values['require-all']) {
    const missing = US_STATES.map((s) => s.slug).filter((s) => !slugs.includes(s));
    if (missing.length > 0) {
      throw new Error(`missing ${missing.length} states: ${missing.join(', ')}`);
    }
  }
  const packs: BuiltPack[] = await Promise.all(
    slugs.map(async (slug) => ({
      slug,
      raw: await readFile(join(dir, `${slug}.srsl`)),
      gzip: await readFile(join(dir, `${slug}.srsl.gz`)),
    })),
  );
  let manifest = buildManifest(packs, { version: values.version });
  if (values.previous) {
    let previous: unknown = null;
    try {
      previous = JSON.parse(await readFile(resolve(cwd, values.previous), 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    const built = manifest.states.length;
    manifest = mergeManifest(manifest, previous);
    const carried = manifest.states.length - built;
    if (carried > 0) console.log(`manifest: ${carried} states kept from the previous manifest`);
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`manifest: ${manifest.states.length} states`);
}

export async function runFetch(args: string[], cwd: string): Promise<string> {
  const { values } = parseArgs({
    args,
    options: {
      state: { type: 'string' },
      out: { type: 'string' },
      cache: { type: 'string' },
    },
  });
  if (!values.state || !values.out || !values.cache) throw new Error(USAGE);
  const cache = resolve(cwd, values.cache);
  await mkdir(cache, { recursive: true });
  const result = await fetchState(
    values.state,
    { out: resolve(cwd, values.out), cache },
    nodeFetchDeps,
  );
  return `${values.state}\t${result.description}\n`;
}

export async function main(argv: string[]): Promise<number> {
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const [command, ...rest] = argv;
  try {
    if (command === 'build') await runBuild(rest, cwd);
    else if (command === 'summary') process.stdout.write(await runSummary(rest, cwd));
    else if (command === 'manifest') await runManifest(rest, cwd);
    else if (command === 'fetch') process.stdout.write(await runFetch(rest, cwd));
    else {
      console.log(USAGE);
      return command === '--help' || command === undefined ? 0 : 1;
    }
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main(process.argv.slice(2));
}
