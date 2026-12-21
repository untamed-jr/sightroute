import { PackBuilder, type PackSummary } from './encode';
import { DEFAULT_TILE_SIZE_E5, ROAD_CLASSES, roadClassCode, type RoadClass } from './format';
import { lineLengthM, simplify, type LonLat } from './geometry';
import { hasLimit, MAXSPEED_FORMS, readWayLimits, type MaxspeedForm } from './maxspeed';

export interface ClassCoverage {
  ways: number;
  waysWithLimit: number;
  /** Total length of the class, metres. */
  lengthM: number;
  /** Length with a usable maxspeed (a number, none or signals) in at least one direction. */
  withLimitM: number;
}

export interface BuildStats {
  state: string;
  ways: {
    /** GeoJSON features read. */
    read: number;
    /** Written to the pack. */
    kept: number;
    skippedClass: number;
    skippedArea: number;
    skippedGeometry: number;
    /** Ways without a usable limit (counted for coverage, never packed). */
    noLimit: number;
    /** Ways with a limit whose geometry collapsed after quantizing. */
    collapsed: number;
    /** Ways with a limit byte for each direction that differ. */
    directional: number;
    /** Ways packed with the bare-number unit rule. */
    unitAssumed: number;
  };
  coverage: Record<RoadClass, ClassCoverage>;
  /** Count of maxspeed, maxspeed:forward and maxspeed:backward values by form. */
  forms: Record<MaxspeedForm, number>;
  /** Sample of distinct values per unusual form, to eyeball. */
  formSamples: Partial<Record<MaxspeedForm, string[]>>;
  pack: PackSummary & {
    /** Points of the packed roads as read. */
    pointsBeforeSimplify: number;
    /** The same roads after simplification, before tile splitting adds boundary points. */
    pointsSimplified: number;
    rawBytes: number;
  };
}

export interface BuildOptions {
  state: string;
  toleranceM?: number;
  tileSizeE5?: number;
}

const SAMPLE_FORMS: MaxspeedForm[] = [
  'bare',
  'bare_kmh',
  'kmh',
  'knots',
  'implicit',
  'list',
  'invalid',
];

interface Feature {
  geometry?: { type?: string; coordinates?: unknown };
  properties?: Record<string, unknown>;
}

export function emptyStats(state: string): BuildStats {
  return {
    state,
    ways: {
      read: 0,
      kept: 0,
      skippedClass: 0,
      skippedArea: 0,
      skippedGeometry: 0,
      noLimit: 0,
      collapsed: 0,
      directional: 0,
      unitAssumed: 0,
    },
    coverage: Object.fromEntries(
      ROAD_CLASSES.map((c) => [c, { ways: 0, waysWithLimit: 0, lengthM: 0, withLimitM: 0 }]),
    ) as Record<RoadClass, ClassCoverage>,
    forms: Object.fromEntries(MAXSPEED_FORMS.map((f) => [f, 0])) as Record<MaxspeedForm, number>,
    formSamples: {},
    pack: {
      tiles: 0,
      pieces: 0,
      points: 0,
      roads: 0,
      pointsBeforeSimplify: 0,
      pointsSimplified: 0,
      rawBytes: 0,
    },
  };
}

/**
 * Builds a pack from GeoJSON-seq lines, as written by
 * `osmium export -f geojsonseq --geometry-types=linestring`. Streams: only the simplified,
 * quantized roads with a limit are held in memory.
 */
export async function buildPack(
  lines: AsyncIterable<string> | Iterable<string>,
  options: BuildOptions,
): Promise<{ bytes: Uint8Array; stats: BuildStats }> {
  const tolerance = options.toleranceM ?? 5;
  const builder = new PackBuilder(options.tileSizeE5 ?? DEFAULT_TILE_SIZE_E5);
  const stats = emptyStats(options.state);
  const samples = new Map<MaxspeedForm, Set<string>>();

  for await (const rawLine of lines) {
    // osmium may prefix each record with an RS (0x1E) character.
    const line = (rawLine.charCodeAt(0) === 0x1e ? rawLine.slice(1) : rawLine).trim();
    if (line === '') continue;
    stats.ways.read++;
    const f = JSON.parse(line) as Feature;
    const props = f.properties ?? {};
    const highway = props.highway;
    const classCode = typeof highway === 'string' ? roadClassCode(highway) : -1;
    if (classCode < 0) {
      stats.ways.skippedClass++;
      continue;
    }
    if (props.area === 'yes') {
      stats.ways.skippedArea++;
      continue;
    }
    if (f.geometry?.type !== 'LineString' || !Array.isArray(f.geometry.coordinates)) {
      stats.ways.skippedGeometry++;
      continue;
    }
    const coords = f.geometry.coordinates as LonLat[];
    if (coords.length < 2) {
      stats.ways.skippedGeometry++;
      continue;
    }
    const roadClass = ROAD_CLASSES[classCode] as RoadClass;
    const limits = readWayLimits(props);
    for (const form of limits.forms) {
      stats.forms[form]++;
      if (SAMPLE_FORMS.includes(form)) {
        let set = samples.get(form);
        if (!set) samples.set(form, (set = new Set()));
        if (set.size < 12) {
          for (const k of ['maxspeed', 'maxspeed:forward', 'maxspeed:backward']) {
            if (typeof props[k] === 'string') set.add(props[k] as string);
          }
        }
      }
    }
    const length = lineLengthM(coords);
    const cov = stats.coverage[roadClass];
    cov.ways++;
    cov.lengthM += length;
    if (!hasLimit(limits)) {
      stats.ways.noLimit++;
      continue;
    }
    cov.waysWithLimit++;
    cov.withLimitM += length;

    const ordered = limits.reverse ? coords.slice().reverse() : coords;
    const simplified = simplify(ordered, tolerance);
    stats.pack.pointsBeforeSimplify += coords.length;
    stats.pack.pointsSimplified += simplified.length;
    const added = builder.add({
      coords: simplified,
      classCode,
      forward: limits.forward,
      backward: limits.backward,
      oneway: limits.oneway,
      unitAssumed: limits.unitAssumed,
    });
    if (!added) {
      stats.ways.collapsed++;
      continue;
    }
    stats.ways.kept++;
    if (limits.forward !== limits.backward) stats.ways.directional++;
    if (limits.unitAssumed) stats.ways.unitAssumed++;
  }

  const { bytes, summary } = builder.build();
  stats.pack = { ...stats.pack, ...summary, rawBytes: bytes.length };
  stats.formSamples = Object.fromEntries([...samples].map(([k, v]) => [k, [...v]]));
  return { bytes, stats };
}
