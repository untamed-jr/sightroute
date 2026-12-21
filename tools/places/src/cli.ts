import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createGunzip } from 'node:zlib';
import { buildIndex, DEFAULT_MIN_CONFIDENCE, type BuildReport } from './build';
import { D1Estimate, type D1Result } from './d1';
import { formatSummary } from './summary';

export const USAGE = `Usage:
  npm run build -w tools/places -- build --input <file.ndjson[.gz]|-> --out <dir> [options]
  npm run build -w tools/places -- summary --dir <dir> [--release <name>]

build    Writes <dir>/cells/v1/<cell>.srp (one R2 object per cell) and <dir>/report.json.
         --input <file|->         Extract from scripts/extract.py ("-" for stdin); .gz is unzipped
         --min-confidence <n>     Overture confidence cut-off (default ${DEFAULT_MIN_CONFIDENCE})
         --d1-every <n>           Also measure a D1 (SQLite + FTS5) copy of every nth place (0: skip)
summary  Prints the Markdown job summary from <dir>/report.json (and <dir>/d1.json,
         <dir>/extract.json and <dir>/extract.ndjson.gz when present).

Relative paths resolve against the directory npm was run from.`;

function here(path: string): string {
  return resolve(process.env.INIT_CWD ?? process.cwd(), path);
}

function inputStream(path: string): Readable {
  const raw: Readable = path === '-' ? process.stdin : createReadStream(here(path));
  return path.endsWith('.gz') ? raw.pipe(createGunzip()) : raw;
}

/**
 * The lines of the input. A generator, so the stream is opened only once the builder starts
 * reading: a readline interface made earlier emits lines nobody is listening to yet, and they are
 * lost.
 */
async function* inputLines(path: string): AsyncGenerator<string> {
  yield* createInterface({ input: inputStream(path), crlfDelay: Infinity });
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

async function fileSize(path: string): Promise<number | undefined> {
  try {
    return (await stat(path)).size;
  } catch {
    return undefined;
  }
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      input: { type: 'string' },
      out: { type: 'string' },
      dir: { type: 'string' },
      release: { type: 'string' },
      'min-confidence': { type: 'string' },
      'd1-every': { type: 'string' },
    },
  });

  if (command === 'build' && values.input && values.out) {
    const outDir = here(values.out);
    const every = Number(values['d1-every'] ?? '0');
    const d1 = every > 0 ? new D1Estimate(join(outDir, 'd1-sample.sqlite'), every) : null;
    const report = await buildIndex(inputLines(values.input), {
      outDir,
      minConfidence: values['min-confidence'] ? Number(values['min-confidence']) : undefined,
      onRecord: d1 ? (r, cell) => d1.add(r, cell) : undefined,
    });
    if (d1) await writeFile(join(outDir, 'd1.json'), JSON.stringify(d1.finish(), null, 2));
    console.log(
      `kept ${report.kept} of ${report.rowsRead} places in ${report.cells} cells, ${report.bytes} bytes`,
    );
    return 0;
  }

  if (command === 'summary' && values.dir) {
    const dir = here(values.dir);
    const report = await readJson<BuildReport>(join(dir, 'report.json'));
    if (!report) {
      console.error(`No report.json in ${dir}`);
      return 1;
    }
    const extract = await readJson<{ extractSeconds?: number }>(join(dir, 'extract.json'));
    process.stdout.write(
      formatSummary(report, {
        release: values.release,
        extractSeconds: extract?.extractSeconds,
        d1: await readJson<D1Result>(join(dir, 'd1.json')),
        ndjsonGzBytes: await fileSize(join(dir, 'extract.ndjson.gz')),
      }),
    );
    return 0;
  }

  console.error(USAGE);
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err);
      process.exit(1);
    },
  );
}
