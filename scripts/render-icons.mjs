// Renders the app icons, splash and favicons from the SVG sources in brand/icon/,
// and copies the logos the website uses into site/assets/.
//
//   node scripts/render-icons.mjs
//
// With --pucks, renders only the trip map's driver markers from brand/puck/ into
// apps/mobile/assets/puck/ at @1x, @2x and @3x.
//
// Outputs exact sizes with @resvg/resvg-js (no system fonts, no network) and
// checks each result: the iOS icon must be opaque RGB with no alpha channel,
// the Android foreground must keep the mark inside the 66/108 safe circle.
import { Resvg } from '@resvg/resvg-js';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (name) => join(root, 'brand', 'icon', name);
const app = (name) => join(root, 'apps', 'mobile', 'assets', name);
const site = (name) => join(root, 'site', 'assets', name);

/** @typedef {{ source: string, out: string[], size: number, opaque?: boolean, check?: (img: Image) => string | undefined }} Job */
/** @typedef {{ pixels: Buffer, width: number, height: number }} Image */

const DARK = [0x0b, 0x0f, 0x14];

// ---- PNG encoding --------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/**
 * Encode 8-bit RGBA pixels as PNG. With `rgb`, the alpha channel is dropped and
 * the file uses colour type 2 (truecolour, no alpha).
 */
function encodePng({ pixels, width, height }, { rgb = false } = {}) {
  const channels = rgb ? 3 : 4;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const d = y * (stride + 1) + 1 + x * channels;
      raw[d] = pixels[s];
      raw[d + 1] = pixels[s + 1];
      raw[d + 2] = pixels[s + 2];
      if (!rgb) raw[d + 3] = pixels[s + 3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = rgb ? 2 : 6; // colour type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- Rendering -----------------------------------------------------------------
/** @returns {Image} */
function render(svgPath, size) {
  const svg = readFileSync(svgPath, 'utf8');
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
    font: { loadSystemFonts: false },
  });
  const img = resvg.render();
  return { pixels: Buffer.from(img.pixels), width: img.width, height: img.height };
}

// ---- Checks --------------------------------------------------------------------
const allOpaque = ({ pixels }) => {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return false;
  return true;
};

/** Largest distance from the centre of any pixel with alpha above 8, in px. */
const inkRadius = ({ pixels, width, height }) => {
  let max = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] > 8) {
        max = Math.max(max, Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2));
      }
    }
  }
  return max;
};

const insideSafeCircle = (img) => {
  // Android adaptive icons: 108 dp canvas, 66 dp safe circle that no mask crops.
  const limit = (img.width * 66) / 108 / 2;
  const r = inkRadius(img);
  return r <= limit
    ? undefined
    : `mark reaches ${r.toFixed(0)} px from centre; safe circle is ${limit.toFixed(0)} px`;
};

const solid = (rgb) => (img) => {
  for (let i = 0; i < img.pixels.length; i += 4) {
    if (rgb.some((v, c) => img.pixels[i + c] !== v) || img.pixels[i + 3] !== 255) {
      return 'background is not a single solid colour';
    }
  }
  return undefined;
};

/** Driver markers (Settings → Driving → Your vehicle), 40 pt on the map. */
const PUCKS = ['arrow', 'car', 'sports', 'pickup', 'motorbike'];
const PUCK_POINTS = 40;
const puckJobs = PUCKS.flatMap((name) =>
  [1, 2, 3].map((scale) => ({
    source: join('..', 'puck', `${name}.svg`),
    out: [app(join('puck', `${name}${scale === 1 ? '' : `@${scale}x`}.png`))],
    size: PUCK_POINTS * scale,
  })),
);
const onlyPucks = process.argv.includes('--pucks');

/** @type {Job[]} */
const appJobs = [
  { source: 'ios.svg', out: [app('icon.png')], size: 1024, opaque: true },
  {
    source: 'android-foreground.svg',
    out: [app('android-icon-foreground.png')],
    size: 1024,
    check: insideSafeCircle,
  },
  {
    source: 'android-background.svg',
    out: [app('android-icon-background.png')],
    size: 1024,
    opaque: true,
    check: solid(DARK),
  },
  {
    source: 'android-monochrome.svg',
    out: [app('android-icon-monochrome.png')],
    size: 1024,
    check: insideSafeCircle,
  },
  { source: 'splash.svg', out: [app('splash-icon.png')], size: 1024, check: insideSafeCircle },
  { source: 'favicon.svg', out: [app('favicon.png'), site('favicon.png')], size: 48 },
  { source: 'ios.svg', out: [site('apple-touch-icon.png')], size: 180, opaque: true },
  { source: 'social-card.svg', out: [site('social-card.png')], size: 1200, opaque: true },
];
/** @type {Job[]} */
const jobs = onlyPucks ? puckJobs : [...appJobs, ...puckJobs];

let failed = false;
for (const job of jobs) {
  const img = render(src(job.source), job.size);
  const problems = [];
  if (img.width !== job.size) problems.push(`width ${img.width} != ${job.size}`);
  if (job.opaque && !allOpaque(img)) problems.push('expected an opaque image');
  const extra = job.check?.(img);
  if (extra) problems.push(extra);
  const png = encodePng(img, { rgb: Boolean(job.opaque) });
  for (const file of job.out) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, png);
    const kind = job.opaque ? 'RGB' : 'RGBA';
    process.stdout.write(
      `${problems.length ? 'FAIL' : 'ok  '} ${relative(root, file)} ${img.width}x${img.height} ${kind} ${(png.length / 1024).toFixed(1)} KB\n`,
    );
  }
  for (const p of problems) process.stderr.write(`     ${job.source}: ${p}\n`);
  if (problems.length) failed = true;
}
// The website uses the vector logos directly.
const siteSvgs = [
  ['brand/logo-mark.svg', 'logo-mark.svg'],
  ['brand/logo-mark-on-light.svg', 'logo-mark-on-light.svg'],
  ['brand/logo-horizontal.svg', 'logo-horizontal.svg'],
  ['brand/logo-horizontal-on-light.svg', 'logo-horizontal-on-light.svg'],
  ['brand/icon/favicon.svg', 'favicon.svg'],
];
for (const [from, to] of onlyPucks ? [] : siteSvgs) {
  copyFileSync(join(root, from), site(to));
  process.stdout.write(`copy ${from} -> ${relative(root, site(to))}\n`);
}

if (failed) process.exit(1);
