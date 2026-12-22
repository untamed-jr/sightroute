import { createRequire } from 'node:module';

import { Resvg } from '@resvg/resvg-js';

import { colors, type ThemeColors } from '../../../apps/mobile/src/theme/tokens';
import { encodeRgbPng, readPngInfo, rgbaToRgb } from './png';

const require = createRequire(import.meta.url);

/** The app's caption weight (`fonts.extrabold` in the app's theme), loaded from its own file. */
export const CAPTION_FONT_FILE =
  require.resolve('@expo-google-fonts/inter/800ExtraBold/Inter_800ExtraBold.ttf');

export interface FrameOptions {
  /** The raw screenshot, a PNG from `xcrun simctl io booted screenshot`. */
  screenshot: Uint8Array;
  caption: string;
  width: number;
  height: number;
  /** The app look the frame uses: Night drive (default) or Daylight. */
  look?: 'dark' | 'light';
}

/** Where things go on the canvas; exported for the tests. */
export interface FrameLayout {
  fontSize: number;
  lineHeight: number;
  lines: string[];
  barY: number;
  captionY: number;
  shot: { x: number; y: number; width: number; height: number; radius: number };
}

/** Inter ExtraBold's average advance per character, as a share of the font size (measured). */
const AVERAGE_ADVANCE = 0.56;

/** Greedy word wrap to `maxChars` a line. */
export function wrapCaption(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length === 2 ? balanceTwoLines(lines.join(' ')) : lines;
}

/** Two lines of about equal length, so no word is left alone on the second. */
function balanceTwoLines(text: string): string[] {
  const words = text.split(' ');
  let best = [text];
  let bestLongest = Infinity;
  for (let i = 1; i < words.length; i++) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const longest = Math.max(pair[0]!.length, pair[1]!.length);
    if (longest < bestLongest) {
      best = pair;
      bestLongest = longest;
    }
  }
  return best;
}

/** Lays out a caption and a screenshot of `shotWidth` × `shotHeight` on the canvas. */
export function layoutFrame(
  caption: string,
  width: number,
  height: number,
  shotWidth: number,
  shotHeight: number,
): FrameLayout {
  // Sizes follow the short side. A landscape canvas has room for one line of caption, not two.
  const base = Math.min(width, height);
  const maxLines = width > height ? 1 : 2;
  const side = Math.round(base * 0.07);
  const textWidth = width - 2 * side;
  let fontSize = Math.round(base * 0.066);
  let lines = wrapCaption(caption, Math.floor(textWidth / (fontSize * AVERAGE_ADVANCE)));
  // So every caption sits the same way: shrink the type until it fits.
  while (lines.length > maxLines && fontSize > base * 0.04) {
    fontSize = Math.round(fontSize * 0.92);
    lines = wrapCaption(caption, Math.floor(textWidth / (fontSize * AVERAGE_ADVANCE)));
  }
  const lineHeight = Math.round(fontSize * 1.18);
  const top = Math.round(base * (maxLines === 1 ? 0.05 : 0.08));
  const barY = top;
  const captionY = barY + Math.round(base * 0.045) + fontSize;
  // The caption block is always as tall as it can get, so the screenshots line up across the set.
  const captionBottom =
    captionY + lineHeight * (Math.max(lines.length, maxLines) - 1) + fontSize * 0.3;
  const shotTop = Math.round(captionBottom + base * 0.06);
  const bottom = Math.round(base * 0.06);
  const scale = Math.min((width - 2 * side) / shotWidth, (height - shotTop - bottom) / shotHeight);
  const w = Math.round(shotWidth * scale);
  const h = Math.round(shotHeight * scale);
  return {
    fontSize,
    lineHeight,
    lines,
    barY,
    captionY,
    shot: {
      x: Math.round((width - w) / 2),
      y: shotTop,
      width: w,
      height: h,
      // About the corner of an iPhone screen at this size; iPhone Duo's wide one is squarer.
      radius: Math.round(Math.min(w, h) * (Math.max(w, h) < Math.min(w, h) * 1.6 ? 0.05 : 0.1)),
    },
  };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new TypeError(`Not a #rrggbb color: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The SVG of one framed screenshot. */
export function frameSvg(options: FrameOptions, layout: FrameLayout, theme: ThemeColors): string {
  const { width, height } = options;
  const { shot } = layout;
  const image = Buffer.from(options.screenshot).toString('base64');
  const base = Math.min(width, height);
  const barWidth = Math.round(base * 0.09);
  const barHeight = Math.max(4, Math.round(base * 0.008));
  const stroke = Math.max(2, Math.round(base * 0.003));
  const text = layout.lines
    .map(
      (line, i) =>
        `<tspan x="${width / 2}" y="${layout.captionY + i * layout.lineHeight}">${escapeXml(line)}</tspan>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <clipPath id="screen">
      <rect x="${shot.x}" y="${shot.y}" width="${shot.width}" height="${shot.height}" rx="${shot.radius}" ry="${shot.radius}"/>
    </clipPath>
  </defs>
  <rect width="${width}" height="${height}" fill="${theme.background}"/>
  <rect x="${(width - barWidth) / 2}" y="${layout.barY}" width="${barWidth}" height="${barHeight}" rx="${barHeight / 2}" fill="${theme.accent}"/>
  <text text-anchor="middle" font-family="Inter" font-weight="800" font-size="${layout.fontSize}" fill="${theme.text}">${text}</text>
  <image x="${shot.x}" y="${shot.y}" width="${shot.width}" height="${shot.height}" preserveAspectRatio="none" clip-path="url(#screen)" xlink:href="data:image/png;base64,${image}"/>
  <rect x="${shot.x}" y="${shot.y}" width="${shot.width}" height="${shot.height}" rx="${shot.radius}" ry="${shot.radius}" fill="none" stroke="${theme.border}" stroke-width="${stroke}"/>
</svg>`;
}

/**
 * Frames one screenshot: the caption at the top in the app's type and colors, the screenshot
 * scaled below it with rounded corners. No device artwork. Returns a PNG of exactly
 * `width` × `height`, RGB with no alpha channel, as App Store Connect requires.
 */
export function frameScreenshot(options: FrameOptions): Buffer {
  const info = readPngInfo(options.screenshot);
  const theme = colors[options.look ?? 'dark'];
  const layout = layoutFrame(
    options.caption,
    options.width,
    options.height,
    info.width,
    info.height,
  );
  const svg = frameSvg(options, layout, theme);
  const rendered = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { fontFiles: [CAPTION_FONT_FILE], loadSystemFonts: false, defaultFontFamily: 'Inter' },
  }).render();
  if (rendered.width !== options.width || rendered.height !== options.height) {
    throw new Error(
      `Rendered ${rendered.width}×${rendered.height}, not ${options.width}×${options.height}`,
    );
  }
  const rgb = rgbaToRgb(rendered.pixels, hexToRgb(theme.background));
  return encodeRgbPng(rendered.width, rendered.height, rgb);
}
