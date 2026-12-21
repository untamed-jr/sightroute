import { LIMIT_MAX_MPH, LIMIT_NONE, LIMIT_UNKNOWN, LIMIT_VARIABLE } from './format';

/**
 * How a maxspeed value was written. Counted per state so we can see how US mappers tag:
 * - mph: "35 mph" (the documented US form)
 * - bare: a bare number up to 85, read as mph (see BARE_MPH_MAX)
 * - bare_kmh: a bare number above 85, read as km/h (the OSM default unit)
 * - kmh, knots: an explicit metric or nautical unit, converted to mph
 * - none: maxspeed=none
 * - variable: signals or variable
 * - implicit: a legal-default reference such as US:urban or US:CA:rural (no number)
 * - list: several values ("35;45") or a range ("25-35"); the lowest is kept
 * - invalid: anything else
 */
export type MaxspeedForm =
  | 'mph'
  | 'bare'
  | 'bare_kmh'
  | 'kmh'
  | 'knots'
  | 'none'
  | 'variable'
  | 'implicit'
  | 'list'
  | 'invalid';

export const MAXSPEED_FORMS: readonly MaxspeedForm[] = [
  'mph',
  'bare',
  'bare_kmh',
  'kmh',
  'knots',
  'none',
  'variable',
  'implicit',
  'list',
  'invalid',
];

export interface ParsedMaxspeed {
  /** Limit byte: mph, or LIMIT_UNKNOWN / LIMIT_VARIABLE / LIMIT_NONE. */
  limit: number;
  form: MaxspeedForm;
  /** True when the unit came from the bare-number rule, not the tag. */
  unitAssumed: boolean;
}

/**
 * The OSM wiki says a bare number is km/h and that US limits must carry " mph". In practice US
 * mappers sometimes leave the unit off, and every US speed sign is in mph, so a bare number is
 * far more likely to be mph: a bare "35" read as km/h would show 22 mph. No US posted limit is
 * above 85 mph, so a bare number above that is taken as km/h. The pack marks such roads with
 * FLAG_UNIT_ASSUMED, and the per-state form counts show how often it happens.
 */
export const BARE_MPH_MAX = 85;

const KMH_PER_MPH = 1.609344;
const KNOTS_TO_MPH = 1.150779;

const UNKNOWN: ParsedMaxspeed = { limit: LIMIT_UNKNOWN, form: 'invalid', unitAssumed: false };

function toLimitByte(mph: number): number {
  const rounded = Math.round(mph);
  return rounded >= 1 && rounded <= LIMIT_MAX_MPH ? rounded : LIMIT_UNKNOWN;
}

/** One value, no lists. */
function parseSingle(raw: string): ParsedMaxspeed {
  const v = raw.trim().toLowerCase();
  if (v === '') return UNKNOWN;
  if (v === 'none' || v === 'unlimited')
    return { limit: LIMIT_NONE, form: 'none', unitAssumed: false };
  if (v === 'signals' || v === 'variable') {
    return { limit: LIMIT_VARIABLE, form: 'variable', unitAssumed: false };
  }
  if (v === 'walk' || /^[a-z]{2}(:[a-z0-9_]+)+$/.test(v)) {
    return { limit: LIMIT_UNKNOWN, form: 'implicit', unitAssumed: false };
  }
  const m = /^(\d+(?:\.\d+)?)\s*(mph|km\/h|kmh|kph|knots)?$/.exec(v);
  if (!m) return UNKNOWN;
  const n = Number(m[1]);
  const unit = m[2];
  let limit: number;
  let form: MaxspeedForm;
  let unitAssumed = false;
  if (unit === 'mph') {
    limit = toLimitByte(n);
    form = 'mph';
  } else if (unit === 'knots') {
    limit = toLimitByte(n * KNOTS_TO_MPH);
    form = 'knots';
  } else if (unit) {
    limit = toLimitByte(n / KMH_PER_MPH);
    form = 'kmh';
  } else if (n <= BARE_MPH_MAX) {
    limit = toLimitByte(n);
    form = 'bare';
    unitAssumed = true;
  } else {
    limit = toLimitByte(n / KMH_PER_MPH);
    form = 'bare_kmh';
    unitAssumed = true;
  }
  return limit === LIMIT_UNKNOWN ? UNKNOWN : { limit, form, unitAssumed };
}

/** Parses one maxspeed tag value into a limit byte. */
export function parseMaxspeed(raw: string): ParsedMaxspeed {
  // Lists ("35;45", "35 mph; 45 mph") and ranges ("25-35", "25-35 mph"): keep the lowest.
  const range = /^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*([a-z/]*)\s*$/i.exec(raw);
  const parts = range
    ? [`${range[1]} ${range[3]}`, `${range[2]} ${range[3]}`]
    : raw.includes(';')
      ? raw.split(';')
      : null;
  if (!parts) return parseSingle(raw);
  const numeric = parts
    .map(parseSingle)
    .filter((p) => p.limit !== LIMIT_UNKNOWN && p.limit <= LIMIT_MAX_MPH);
  if (numeric.length === 0) return { ...UNKNOWN, form: 'list' };
  const lowest = numeric.reduce((a, b) => (b.limit < a.limit ? b : a));
  return { limit: lowest.limit, form: 'list', unitAssumed: numeric.some((p) => p.unitAssumed) };
}

export interface WayLimits {
  /** Limit byte in the drawn direction of the (possibly reversed) way. */
  forward: number;
  /** Limit byte the other way; equal to forward when there is no direction-specific tag. */
  backward: number;
  oneway: boolean;
  /** The way should be reversed so that "forward" is the direction of travel (oneway=-1). */
  reverse: boolean;
  unitAssumed: boolean;
  /** Form of each maxspeed, maxspeed:forward and maxspeed:backward value present. */
  forms: MaxspeedForm[];
}

type Tags = Record<string, unknown>;

function str(tags: Tags, key: string): string | undefined {
  const v = tags[key];
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined;
}

/** Reads the limits of a highway way from its tags. */
export function readWayLimits(tags: Tags): WayLimits {
  const forms: MaxspeedForm[] = [];
  const parse = (key: string): ParsedMaxspeed | undefined => {
    const v = str(tags, key);
    if (v === undefined) return undefined;
    const p = parseMaxspeed(v);
    forms.push(p.form);
    return p;
  };
  const both = parse('maxspeed');
  const fwd = parse('maxspeed:forward') ?? both;
  const bwd = parse('maxspeed:backward') ?? both;

  const onewayTag = str(tags, 'oneway');
  const reverse = onewayTag === '-1';
  const oneway =
    reverse ||
    onewayTag === 'yes' ||
    onewayTag === 'true' ||
    onewayTag === '1' ||
    (str(tags, 'junction') === 'roundabout' && onewayTag !== 'no') ||
    (str(tags, 'highway') === 'motorway' && onewayTag !== 'no');

  let forward = fwd?.limit ?? LIMIT_UNKNOWN;
  let backward = bwd?.limit ?? LIMIT_UNKNOWN;
  if (reverse) [forward, backward] = [backward, forward];
  if (oneway) backward = forward;
  const unitAssumed = [fwd, bwd].some((p) => p?.unitAssumed === true);
  return { forward, backward, oneway, reverse, unitAssumed, forms };
}

/** True if the limit byte says something useful for the pack. */
export function hasLimit(limits: WayLimits): boolean {
  return limits.forward !== LIMIT_UNKNOWN || limits.backward !== LIMIT_UNKNOWN;
}
