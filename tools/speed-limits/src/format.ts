/**
 * Speed-limit pack format, version 1. Shared by the encoder and the decoder; no imports, so the
 * app can copy `format.ts`, `varint.ts` and `decode.ts` as they are.
 *
 * All integers are little-endian. Coordinates are in units of 1e-5 degrees ("e5").
 *
 * Header (32 bytes):
 *   0  u8[4] magic "SRSL"
 *   4  u8    version (1)
 *   5  u8    flags (reserved, 0)
 *   6  u16   header size in bytes (32), so a later version can grow it
 *   8  u32   tile size in e5 units (5000 = 0.05 degrees)
 *  12  i32   tile X of column 0 (floor(lon_e5 / tileSize))
 *  16  i32   tile Y of row 0 (floor(lat_e5 / tileSize))
 *  20  u16   columns
 *  22  u16   rows
 *  24  u32   number of non-empty tiles (N)
 *  28  u32   road piece count (a road crossing several tiles has one piece per tile)
 *
 * Tile directory (N entries of 12 bytes, sorted by key, so a reader can binary-search it):
 *   u32 key = row * columns + column
 *   u32 byte offset of the tile body, from the start of the pack
 *   u32 byte length of the tile body
 *
 * Tile body: a varint road count, then for each road:
 *   u8      forward limit (see LIMIT_*; mph otherwise)
 *   u8      flags: bits 0-3 road class (ROAD_CLASSES index), bit 4 oneway,
 *           bit 5 a backward limit byte follows, bit 6 the unit was assumed (bare number)
 *   [u8]    backward limit, if flag bit 5
 *   varint  point count (>= 2)
 *   then point count pairs of zigzag varints (dLon, dLat): the first is relative to the tile's
 *   south-west corner, each later one to the previous point.
 *
 * "Forward" is the direction the OSM way is drawn in. When there is no backward byte, the
 * forward limit applies both ways.
 */

export const MAGIC = 'SRSL';
export const FORMAT_VERSION = 1;
export const HEADER_SIZE = 32;
export const DIRECTORY_ENTRY_SIZE = 12;

/** 0.05 degrees, about 5.5 km north-south. */
export const DEFAULT_TILE_SIZE_E5 = 5000;

/** Limit byte: no limit known for this direction. */
export const LIMIT_UNKNOWN = 0;
/** Limit byte: variable limit (maxspeed=signals or variable). */
export const LIMIT_VARIABLE = 254;
/** Limit byte: no limit (maxspeed=none). */
export const LIMIT_NONE = 255;
/** Highest limit byte that is a speed in mph. */
export const LIMIT_MAX_MPH = 200;

export const FLAG_CLASS_MASK = 0x0f;
export const FLAG_ONEWAY = 0x10;
export const FLAG_HAS_BACKWARD = 0x20;
export const FLAG_UNIT_ASSUMED = 0x40;

/** Road classes, in the order of their 4-bit code. */
export const ROAD_CLASSES = [
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
  'service',
] as const;

export type RoadClass = (typeof ROAD_CLASSES)[number];

export function roadClassCode(highway: string): number {
  return (ROAD_CLASSES as readonly string[]).indexOf(highway);
}
