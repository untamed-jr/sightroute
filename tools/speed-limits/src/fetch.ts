/**
 * Gets one state's OpenStreetMap extract onto disk, trying the sources of `sources.ts` in
 * order. Downloads are sequential and carry the project's User-Agent.
 *
 * A cache directory, kept for the whole run, holds:
 * - `geofabrik-failures`: Geofabrik failures in a row, so a Geofabrik that refuses every
 *   connection is given up on after a few states instead of costing minutes per state;
 * - `{region}.roads.osm.pbf`: a region extract cut down to the roads we read. Each region is
 *   downloaded at most once per run (checked against its `.md5`), filtered, and the raw file
 *   deleted at once: the four raw regions are 2 to 4.6 GB each, about 13 GB together;
 * - `{region}.failed`: a region that couldn't be downloaded, so the next states don't try again.
 *
 * Everything that touches the network or osmium goes through {@link FetchDeps}, so the
 * selection logic is tested without either.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ROAD_CLASSES } from './format';
import {
  describeSource,
  GEOFABRIK_FAILURE_LIMIT,
  sourcesFor,
  type OsmFrRegion,
  type Source,
} from './sources';

/** osmium tags-filter expression for the road classes we read. */
export const OSMIUM_FILTER = `w/highway=${ROAD_CLASSES.join(',')}`;

export const USER_AGENT = 'Sightroute-speed-limit-packs (github.com/untamed-jr/sightroute)';

export interface FetchDeps {
  /** Downloads a URL to a file, or throws. `resume` continues a partial file. */
  download(
    url: string,
    dest: string,
    opts: { kind: 'state' | 'region'; resume?: boolean },
  ): Promise<void>;
  /** Fetches a small text file, or throws. */
  text(url: string): Promise<string>;
  /** Runs osmium with these arguments, or throws. */
  osmium(args: string[]): Promise<void>;
  md5(file: string): Promise<string>;
  exists(file: string): Promise<boolean>;
  readText(file: string): Promise<string>;
  writeText(file: string, text: string): Promise<void>;
  remove(file: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  log(message: string): void;
}

export interface FetchResult {
  source: Source;
  description: string;
}

const failuresFile = (cache: string) => join(cache, 'geofabrik-failures');

async function geofabrikFailures(cache: string, deps: FetchDeps): Promise<number> {
  if (!(await deps.exists(failuresFile(cache)))) return 0;
  const n = Number((await deps.readText(failuresFile(cache))).trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Parses an `.md5` file (`<hash>  <name>`). */
export function parseMd5(text: string): string {
  const hash = text.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!/^[0-9a-f]{32}$/.test(hash)) throw new Error(`not an md5 file: ${text.slice(0, 80)}`);
  return hash;
}

/** The roads-only copy of a region, downloading and filtering it on first use in a run. */
export async function regionRoads(
  source: Extract<Source, { kind: 'osmfr-region' }>,
  cache: string,
  deps: FetchDeps,
): Promise<string> {
  const region: OsmFrRegion = source.region;
  const roads = join(cache, `${region}.roads.osm.pbf`);
  const failed = join(cache, `${region}.failed`);
  if (await deps.exists(roads)) return roads;
  if (await deps.exists(failed)) throw new Error(`${region} already failed in this run`);
  const raw = join(cache, `${region}.osm.pbf`);
  const tmp = `${roads}.tmp`;
  try {
    let ok = false;
    for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
      const expected = parseMd5(await deps.text(source.md5Url));
      deps.log(`downloading ${source.url} (attempt ${attempt})`);
      // A partial file from a broken transfer is resumed, not started again.
      await deps.download(source.url, raw, { kind: 'region', resume: true });
      const actual = await deps.md5(raw);
      if (actual === expected) ok = true;
      else {
        // Most likely republished between the .md5 and the download: start again from scratch.
        deps.log(`${region}: md5 ${actual}, expected ${expected}`);
        await deps.remove(raw);
      }
    }
    if (!ok) throw new Error(`${region}: md5 mismatch twice`);
    await deps.osmium(['tags-filter', raw, OSMIUM_FILTER, '-o', tmp, '-f', 'pbf', '--overwrite']);
    await deps.rename(tmp, roads);
    return roads;
  } catch (err) {
    await deps.remove(tmp);
    await deps.writeText(failed, err instanceof Error ? err.message : String(err));
    throw err;
  } finally {
    await deps.remove(raw);
  }
}

/** Writes the state's extract to `out`, from the first source that works. */
export async function fetchState(
  slug: string,
  opts: { out: string; cache: string },
  deps: FetchDeps,
): Promise<FetchResult> {
  const failures = await geofabrikFailures(opts.cache, deps);
  if (failures >= GEOFABRIK_FAILURE_LIMIT) {
    deps.log(`Geofabrik failed ${failures} times in a row in this run; not trying it`);
  }
  const sources = sourcesFor(slug, { geofabrikFailures: failures });
  const errors: string[] = [];
  for (const source of sources) {
    const description = describeSource(source);
    try {
      await deps.remove(opts.out);
      if (source.kind === 'osmfr-region') {
        const roads = await regionRoads(source, opts.cache, deps);
        await deps.osmium([
          'extract',
          '--bbox',
          source.bbox.join(','),
          '--strategy',
          'complete_ways',
          roads,
          '-o',
          opts.out,
          '-f',
          'pbf',
          '--overwrite',
        ]);
      } else {
        await deps.download(source.url, opts.out, { kind: 'state' });
      }
      if (source.kind === 'geofabrik') await deps.writeText(failuresFile(opts.cache), '0\n');
      return { source, description };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      deps.log(`${slug}: ${description} failed: ${message}`);
      errors.push(`${description}: ${message}`);
      if (source.kind === 'geofabrik') {
        const now = (await geofabrikFailures(opts.cache, deps)) + 1;
        await deps.writeText(failuresFile(opts.cache), `${now}\n`);
      }
    }
  }
  await deps.remove(opts.out);
  throw new Error(`${slug}: no source worked (${errors.join('; ') || 'none to try'})`);
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((res, rej) => {
    // stdout goes to stderr: the fetch command's stdout carries only its result line.
    const child = spawn(cmd, args, { stdio: ['ignore', 2, 'inherit'] });
    child.on('error', rej);
    child.on('close', (code) =>
      code === 0 ? res() : rej(new Error(`${cmd} exited with code ${code}`)),
    );
  });
}

function capture(cmd: string, args: string[]): Promise<string> {
  return new Promise((res, rej) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    child.on('error', rej);
    child.on('close', (code) =>
      code === 0 ? res(out) : rej(new Error(`${cmd} exited with code ${code}`)),
    );
  });
}

/** curl options shared by every request: fail on HTTP errors, give up on a dead host or stall. */
const CURL_COMMON = [
  '-fsSL',
  '-A',
  USER_AGENT,
  '--connect-timeout',
  '30',
  // A transfer slower than 50 kB/s for two minutes is treated as stalled.
  '--speed-limit',
  '51200',
  '--speed-time',
  '120',
];

/** The real thing: curl and osmium on the PATH. */
export const nodeFetchDeps: FetchDeps = {
  async download(url, dest, { kind, resume }) {
    // Geofabrik's resets and refused connections are covered by --retry-all-errors. State
    // files get two retries (a dead host fails fast and the next source takes over); a region,
    // the last resort, gets more and resumes where it stopped.
    const retries =
      kind === 'region'
        ? ['--retry', '5', '--retry-delay', '30']
        : ['--retry', '2', '--retry-delay', '20'];
    await run('curl', [
      ...CURL_COMMON,
      ...retries,
      '--retry-all-errors',
      ...(resume ? ['-C', '-'] : []),
      '-o',
      dest,
      url,
    ]);
  },
  text: (url) => capture('curl', [...CURL_COMMON, '--retry', '3', '--retry-all-errors', url]),
  osmium: (args) => run('osmium', args),
  md5: (file) =>
    new Promise((res, rej) => {
      const hash = createHash('md5');
      createReadStream(file)
        .on('error', rej)
        .on('data', (chunk) => hash.update(chunk))
        .on('end', () => res(hash.digest('hex')));
    }),
  exists: (file) =>
    access(file).then(
      () => true,
      () => false,
    ),
  readText: (file) => readFile(file, 'utf8'),
  writeText: (file, text) => writeFile(file, text),
  remove: (file) => rm(file, { force: true }),
  rename: (from, to) => rename(from, to),
  log: (message) => console.error(message),
};
