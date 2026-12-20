// Builds Sightroute's two bundled map styles, Daylight (light) and Night drive (dark), by
// recoloring a pinned copy of OpenFreeMap Liberty. Run from the repo root: `npm run map-style`.
//
// The output still loads tiles, glyphs and sprites from tiles.openfreemap.org only. See
// README.md in this folder for how to update the pinned Liberty copy.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as prettier from 'prettier';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const LIBERTY = join(here, 'liberty.json');
const OUT_DIR = join(root, 'apps', 'mobile', 'assets', 'map');

/** The two looks. Token names follow the plan (docs/superpowers/plans/2026-12-20-map-theme.md). */
export const PALETTES = {
  daylight: {
    land: '#F5F3EF',
    resid: '#F0EDE8',
    park: '#CDE9C2',
    wood: '#C4E2B6',
    grass: '#D6EDCB',
    water: '#A8D4F2',
    bldg: '#E5E1DA',
    bldg3d: '#ECE8E1',
    bldgOp: 0.9,
    motorway: '#FFD36B',
    motorwayCase: '#E3B347',
    primary: '#FFFFFF',
    primaryCase: '#D6D1C8',
    secondary: '#FFFFFF',
    secondaryCase: '#DDD8D0',
    minor: '#FFFFFF',
    minorCase: '#E4E0D9',
    path: '#E2DDD4',
    rail: '#CFCAC2',
    label: '#3C3C43',
    halo: '#FFFFFF',
    roadLabel: '#55555C',
    width: 1.0,
    light: 0.15,
  },
  night: {
    land: '#0E1520',
    resid: '#111A26',
    park: '#11241C',
    wood: '#10221A',
    grass: '#12251D',
    water: '#0A2236',
    bldg: '#182231',
    bldg3d: '#1C2738',
    bldgOp: 0.95,
    motorway: '#3C5276',
    motorwayCase: '#2A3A55',
    primary: '#2C3A52',
    primaryCase: '#1E293A',
    secondary: '#27344A',
    secondaryCase: '#1C2636',
    minor: '#212C3D',
    minorCase: '#18212F',
    path: '#1D2735',
    rail: '#253042',
    label: '#A7B6CC',
    halo: '#0A0F17',
    roadLabel: '#8D9DB4',
    width: 1.1,
    light: 0.3,
  },
};

/** Output file for each look, under apps/mobile/assets/map. */
const OUTPUTS = { daylight: 'daylight.json', night: 'night.json' };

/** Layers the app doesn't draw: shaded relief, area hatching, one-way arrows and POIs. */
function dropLayer(id) {
  return (
    id === 'natural_earth' ||
    id === 'road_area_pattern' ||
    id.includes('hatching') ||
    id.includes('one_way') ||
    id.startsWith('poi_')
  );
}

/** Scales a line width: a number, an `interpolate` expression's outputs, or legacy stops. */
function scaleWidth(value, k) {
  if (k === 1) return value;
  if (typeof value === 'number') return value * k;
  if (Array.isArray(value) && value[0] === 'interpolate') {
    // ['interpolate', curve, input, stop, output, stop, output, ...]: outputs sit at even
    // indices from 4.
    return value.map((x, i) => (i >= 4 && i % 2 === 0 && typeof x === 'number' ? x * k : x));
  }
  if (value && Array.isArray(value.stops)) {
    return { ...value, stops: value.stops.map(([z, w]) => [z, w * k]) };
  }
  throw new Error(`Unknown line-width form: ${JSON.stringify(value)}`);
}

/** The road color for a transportation line layer, by id. */
function roadColor(id, p) {
  const casing = id.includes('casing');
  if (id.includes('motorway')) return casing ? p.motorwayCase : p.motorway;
  if (id.includes('trunk_primary')) return casing ? p.primaryCase : p.primary;
  if (id.includes('secondary_tertiary')) return casing ? p.secondaryCase : p.secondary;
  if (id.includes('rail')) return p.rail;
  if (id.includes('path')) return p.path;
  return casing ? p.minorCase : p.minor;
}

/** Recolors a Liberty style with one palette. Returns a new style; the input is untouched. */
export function recolor(liberty, p) {
  const style = structuredClone(liberty);
  style.layers = style.layers.filter((l) => !dropLayer(l.id));

  // Drop sources no remaining layer uses (Natural Earth's shaded relief).
  const used = new Set(style.layers.map((l) => l.source).filter(Boolean));
  for (const name of Object.keys(style.sources)) if (!used.has(name)) delete style.sources[name];

  style.light = {
    anchor: 'viewport',
    color: '#ffffff',
    intensity: p.light,
    position: [1.15, 210, 30],
  };

  for (const l of style.layers) {
    const id = l.id;
    const paint = (l.paint ??= {});
    delete paint['fill-pattern'];

    if (id === 'background') paint['background-color'] = p.land;
    else if (id === 'landuse_residential') {
      paint['fill-color'] = p.resid;
      paint['fill-opacity'] = 1;
    } else if (id === 'park') {
      paint['fill-color'] = p.park;
      paint['fill-opacity'] = 1;
      // Liberty outlines parks in bright green, which glows on Night drive's navy.
      paint['fill-outline-color'] = p.park;
    } else if (id === 'park_outline') l.layout = { ...l.layout, visibility: 'none' };
    else if (id === 'landcover_wood') {
      paint['fill-color'] = p.wood;
      paint['fill-opacity'] = 1;
    } else if (id === 'landcover_grass') {
      paint['fill-color'] = p.grass;
      paint['fill-opacity'] = 1;
    } else if (id.startsWith('landuse_') || id.startsWith('landcover_')) {
      paint['fill-color'] = p.resid;
      paint['fill-opacity'] = 1;
    } else if (id === 'water') paint['fill-color'] = p.water;
    // Only line layers take line-color: waterway_line_label is a symbol layer, and a
    // line-color on it fails validation and blanks the whole map.
    else if (id.startsWith('waterway') && l.type === 'line') paint['line-color'] = p.water;
    // Liberty's light airport grounds and runways glare on Night drive's navy.
    else if (id === 'aeroway_fill') paint['fill-color'] = p.bldg;
    else if (id.startsWith('aeroway') && l.type === 'line') paint['line-color'] = p.minor;
    else if (id === 'building') {
      paint['fill-color'] = p.bldg;
      paint['fill-outline-color'] = p.bldg;
    } else if (id === 'building-3d') {
      paint['fill-extrusion-color'] = p.bldg3d;
      paint['fill-extrusion-opacity'] = p.bldgOp;
    } else if (l.type === 'line' && l['source-layer'] === 'transportation') {
      const road = !id.includes('rail') && !id.includes('path');
      paint['line-color'] = roadColor(id, p);
      if (road) {
        if (paint['line-width'] !== undefined) {
          paint['line-width'] = scaleWidth(paint['line-width'], p.width);
        }
        delete paint['line-dasharray'];
      }
      if (id.startsWith('tunnel')) paint['line-opacity'] = 0.6;
    } else if (l.type === 'fill' && l['source-layer'] === 'transportation') {
      paint['fill-color'] = p.minor;
    } else if (id.startsWith('boundary')) paint['line-color'] = p.rail;
    else if (l.type === 'symbol' && !id.includes('shield')) {
      paint['text-color'] = id.startsWith('highway-name') ? p.roadLabel : p.label;
      paint['text-halo-color'] = p.halo;
      paint['text-halo-width'] = 1.4;
    }

    if (Object.keys(paint).length === 0) delete l.paint;
  }
  return style;
}

async function main() {
  const liberty = JSON.parse(await readFile(LIBERTY, 'utf8'));
  for (const [look, file] of Object.entries(OUTPUTS)) {
    const out = join(OUT_DIR, file);
    const style = recolor(liberty, PALETTES[look]);
    const config = (await prettier.resolveConfig(out)) ?? {};
    const text = await prettier.format(JSON.stringify(style, null, 2), {
      ...config,
      filepath: out,
    });
    await writeFile(out, text);
    process.stdout.write(`${look}: ${style.layers.length} layers -> ${relative(root, out)}\n`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
