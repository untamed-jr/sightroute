import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { frameScreenshot } from './frame';
import { readPngInfo } from './png';
import {
  DISPLAY_SIZES,
  LANGUAGES,
  SHOTS,
  shotFileName,
  type DisplaySize,
  type Language,
} from './shots';

export const USAGE = `Usage:
  npm run frame -w tools/store-screenshots -- --in <raw dir> --out <framed dir> [--lang en|es]

<raw dir> holds one folder per display size (6.9, 6.3, duo-inner, duo-outer) of raw simulator screenshots named
01-map.png, 02-camera.png, ... (see src/shots.ts). Framed shots are written to
<framed dir>/<size>/<lang>/ with the same names. Missing raw shots are reported and skipped.`;

export interface FrameRun {
  written: string[];
  missing: string[];
}

export async function frameAll(
  inDir: string,
  outDir: string,
  language: Language,
): Promise<FrameRun> {
  const written: string[] = [];
  const missing: string[] = [];
  for (const size of Object.keys(DISPLAY_SIZES) as DisplaySize[]) {
    const portrait = DISPLAY_SIZES[size];
    const target = join(outDir, size, language);
    for (const [i, shot] of SHOTS.entries()) {
      const name = shotFileName(i, shot.scene);
      const source = join(inDir, size, name);
      if (!existsSync(source)) {
        missing.push(join(size, name));
        continue;
      }
      const screenshot = await readFile(source);
      const raw = readPngInfo(screenshot);
      const [width, height] =
        raw.width > raw.height
          ? [portrait.height, portrait.width]
          : [portrait.width, portrait.height];
      const png = frameScreenshot({ screenshot, caption: shot.caption[language], width, height });
      await mkdir(target, { recursive: true });
      const file = join(target, name);
      await writeFile(file, png);
      const info = readPngInfo(png);
      console.log(`${file}: ${info.width}×${info.height}, no alpha`);
      written.push(file);
    }
  }
  return { written, missing };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      in: { type: 'string' },
      out: { type: 'string' },
      lang: { type: 'string', default: 'en' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || !values.in || !values.out) {
    console.log(USAGE);
    process.exitCode = values.help ? 0 : 2;
    return;
  }
  const language = values.lang as Language;
  if (!LANGUAGES.includes(language)) {
    console.error(`Unknown language "${values.lang}"; use ${LANGUAGES.join(' or ')}.`);
    process.exitCode = 2;
    return;
  }
  const { written, missing } = await frameAll(resolve(values.in), resolve(values.out), language);
  for (const m of missing) console.warn(`Missing raw screenshot: ${m}`);
  console.log(`Framed ${written.length} screenshots (${language}).`);
  if (written.length === 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
