// Writes the shape-coded camera pin bodies (Settings → Accessibility → Shape-coded camera pins)
// to brand/pins/: one SVG per camera type and look, plus shapes.json, the geometry the app's
// CameraTypeBadge draws with (apps/mobile/src/map/pinShapes.ts must match it; a test checks).
//
//   node brand/source/build-pins.mjs
//   node scripts/render-icons.mjs --pins   # renders apps/mobile/assets/pins/*.png
//
// Each pin is the type color filled inside a ring, in a 44 pt box, sized so the speed pin is
// exactly today's round pin at its largest (radius 14 with a 2.5 ring). The type glyph is a
// separate image drawn on top, as before.
//
// Shapes, chosen to stay apart at the smallest pin (about 19 px across):
// - plate reader: a rounded square. Its flat sides and corners stay square at 19 px, where a
//   hexagon's 120° corners blur into a circle.
// - speed: a circle, today's pin.
// - red light: a diamond (a square on its point). Its points are the furthest from a circle and a
//   square of all three, and it fits the tall traffic-light glyph, which a triangle would cut.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'pins');

/** The pin image's box, in points at icon-size 1. */
export const PIN_BOX = 44;
/** Ring width, as the round pin's circle-stroke-width. */
export const RING = 2.5;

/**
 * Pin body (inner) and ring (outer) per camera type, centred in the box. `rect` is a rounded
 * square of half-side `half` and corner radius `rx`, turned by `rotate` degrees.
 */
export const PIN_SHAPES = {
  alpr: {
    shape: 'roundedSquare',
    inner: { kind: 'rect', half: 12.5, rx: 3.5, rotate: 0 },
    outer: { kind: 'rect', half: 12.5 + RING, rx: 3.5 + RING, rotate: 0 },
  },
  speed: {
    shape: 'circle',
    inner: { kind: 'circle', r: 14 },
    outer: { kind: 'circle', r: 14 + RING },
  },
  red_light: {
    shape: 'diamond',
    // Half-diagonal 16: the glyph's corners sit well inside.
    inner: { kind: 'rect', half: 11.3, rx: 3, rotate: 45 },
    outer: { kind: 'rect', half: 11.3 + RING, rx: 3 + RING, rotate: 45 },
  },
};

/**
 * Pin colors per look. Keep in step with `cameraColors`, `pinRing` and the red-light ring in
 * apps/mobile/src/theme/tokens.ts and src/map/styles.ts; tests/cameraPins.test.ts checks the
 * PNGs against them.
 */
export const PIN_COLORS = {
  light: {
    fill: { alpr: '#F2641F', speed: '#6D4AFF', red_light: '#D92D2D' },
    ring: { alpr: '#FFFFFF', speed: '#FFFFFF', red_light: '#FFFFFF' },
  },
  dark: {
    fill: { alpr: '#FFB020', speed: '#A78BFA', red_light: '#FF5C6C' },
    ring: { alpr: '#1B2230', speed: '#1B2230', red_light: '#FFFFFF' },
  },
};

const c = PIN_BOX / 2;

function shapeElement(s, fill) {
  if (s.kind === 'circle') return `<circle cx="${c}" cy="${c}" r="${s.r}" fill="${fill}"/>`;
  const side = s.half * 2;
  const turn = s.rotate ? ` transform="rotate(${s.rotate} ${c} ${c})"` : '';
  return `<rect x="${c - s.half}" y="${c - s.half}" width="${side}" height="${side}" rx="${s.rx}" fill="${fill}"${turn}/>`;
}

export function pinSvg(type, scheme) {
  const { inner, outer } = PIN_SHAPES[type];
  const colors = PIN_COLORS[scheme];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PIN_BOX} ${PIN_BOX}" width="${PIN_BOX}" height="${PIN_BOX}">` +
    shapeElement(outer, colors.ring[type]) +
    shapeElement(inner, colors.fill[type]) +
    '</svg>\n'
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(out, { recursive: true });
  for (const scheme of ['light', 'dark']) {
    for (const type of Object.keys(PIN_SHAPES)) {
      writeFileSync(join(out, `${type}-${scheme}.svg`), pinSvg(type, scheme));
    }
  }
  writeFileSync(
    join(out, 'shapes.json'),
    `${JSON.stringify({ box: PIN_BOX, ring: RING, shapes: PIN_SHAPES }, null, 2)}\n`,
  );
  process.stdout.write('pin SVGs written\n');
}
