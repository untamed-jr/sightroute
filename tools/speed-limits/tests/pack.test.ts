import { describe, expect, it } from 'vitest';
import { decodeAll, nearestLimit, openPack, readHeader } from '../src/decode';
import { PackBuilder, segmentTiles, type RoadInput } from '../src/encode';
import { LIMIT_UNKNOWN, roadClassCode } from '../src/format';
import type { LonLat } from '../src/geometry';

function road(coords: LonLat[], over: Partial<RoadInput> = {}): RoadInput {
  return {
    coords,
    classCode: roadClassCode('primary'),
    forward: 45,
    backward: 45,
    oneway: false,
    unitAssumed: false,
    ...over,
  };
}

function build(roads: RoadInput[]) {
  const b = new PackBuilder();
  for (const r of roads) b.add(r);
  const { bytes, summary } = b.build();
  return { pack: openPack(bytes), bytes, summary };
}

describe('pack round trip', () => {
  it('writes a versioned header', () => {
    const { bytes } = build([
      road([
        [-75.6, 39.71],
        [-75.59, 39.72],
      ]),
    ]);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('SRSL');
    expect(readHeader(bytes)).toMatchObject({
      version: 1,
      headerSize: 32,
      tileSize: 5000,
      tileCount: 1,
      pieceCount: 1,
    });
  });

  it('rejects other files and versions', () => {
    const { bytes } = build([
      road([
        [-75.6, 39.71],
        [-75.59, 39.72],
      ]),
    ]);
    const bad = bytes.slice();
    bad[0] = 0;
    expect(() => openPack(bad)).toThrow(/magic/);
    const v2 = bytes.slice();
    v2[4] = 2;
    expect(() => openPack(v2)).toThrow(/version 2/);
    expect(() => openPack(new Uint8Array(4))).toThrow(/too short/);
  });

  it('returns roads inside one tile exactly, quantized to 1e-5 degrees', () => {
    const coords: LonLat[] = [
      [-75.612344, 39.712346],
      [-75.6101, 39.7131],
      [-75.605, 39.7149],
    ];
    const { pack } = build([
      road(coords, {
        classCode: roadClassCode('secondary_link'),
        forward: 50,
        backward: 35,
        oneway: false,
        unitAssumed: true,
      }),
    ]);
    const [r, ...rest] = decodeAll(pack);
    expect(rest).toHaveLength(0);
    expect(r).toMatchObject({
      roadClass: 'secondary_link',
      forward: 50,
      backward: 35,
      oneway: false,
      unitAssumed: true,
    });
    expect([...(r?.coords ?? [])]).toEqual([
      -7561234, 3971235, -7561010, 3971310, -7560500, 3971490,
    ]);
  });

  it('drops repeated points and roads that collapse to one point', () => {
    const b = new PackBuilder();
    expect(
      b.add(
        road([
          [-75.6, 39.7],
          [-75.600001, 39.700001],
        ]),
      ),
    ).toBe(false);
    expect(
      b.add(
        road([
          [-75.6, 39.7],
          [-75.6, 39.7],
          [-75.59, 39.7],
        ]),
      ),
    ).toBe(true);
    const roads = decodeAll(openPack(b.build().bytes));
    expect(roads).toHaveLength(1);
    expect(roads[0]?.coords).toHaveLength(4);
  });

  it('splits a road across tiles, sharing the boundary segment', () => {
    // Crosses lon -75.60 (a tile edge at 0.05-degree tiles).
    const coords: LonLat[] = [
      [-75.62, 39.71],
      [-75.61, 39.71],
      [-75.59, 39.71],
      [-75.58, 39.71],
    ];
    const { pack, summary } = build([road(coords)]);
    expect(summary).toMatchObject({ tiles: 2, pieces: 2, roads: 1 });
    const pieces = decodeAll(pack).map((r) => [...r.coords]);
    expect(pieces).toContainEqual([-7562000, 3971000, -7561000, 3971000, -7559000, 3971000]);
    expect(pieces).toContainEqual([-7561000, 3971000, -7559000, 3971000, -7558000, 3971000]);
  });

  it('handles an empty pack', () => {
    const { pack } = build([]);
    expect(pack.header.tileCount).toBe(0);
    expect(decodeAll(pack)).toEqual([]);
    expect(nearestLimit(pack, 39.7, -75.6)).toBeNull();
  });
});

describe('segmentTiles', () => {
  it('lists only the tiles a diagonal really crosses', () => {
    // From the middle of tile (0,0) to the middle of tile (2,2): crosses 5 tiles of the 3x3 box.
    const tiles = segmentTiles(2500, 2500, 12500, 12600, 5000).map((t) => t.join(','));
    expect(tiles).toContain('0,0');
    expect(tiles).toContain('1,1');
    expect(tiles).toContain('2,2');
    expect(tiles).not.toContain('2,0');
    expect(tiles).not.toContain('0,2');
  });
});

describe('nearestLimit', () => {
  it('finds a long segment through a tile that holds none of its points', () => {
    // One 13 km segment; the middle tile (-75.60..-75.55) has no vertex.
    const { pack } = build([
      road(
        [
          [-75.64, 39.71],
          [-75.51, 39.71],
        ],
        { forward: 65, backward: 65 },
      ),
    ]);
    const hit = nearestLimit(pack, 39.7101, -75.575);
    expect(hit?.mph).toBe(65);
    expect(hit?.distanceM).toBeCloseTo(11.1, 0);
  });

  it('finds a road across a tile edge from the query point', () => {
    // Road just north of the lat 39.70 tile edge; query just south of it.
    const { pack } = build([
      road(
        [
          [-75.62, 39.70005],
          [-75.61, 39.70005],
        ],
        { forward: 30, backward: 30 },
      ),
    ]);
    expect(nearestLimit(pack, 39.69995, -75.615)?.mph).toBe(30);
  });

  it('returns null beyond the search radius', () => {
    const { pack } = build([
      road([
        [-75.62, 39.71],
        [-75.61, 39.71],
      ]),
    ]);
    expect(nearestLimit(pack, 39.711, -75.615)).toBeNull(); // ~111 m away
    expect(nearestLimit(pack, 39.711, -75.615, undefined, { maxDistanceM: 150 })?.mph).toBe(45);
  });

  it('picks the closest road', () => {
    const { pack } = build([
      road(
        [
          [-75.62, 39.71],
          [-75.61, 39.71],
        ],
        { forward: 25, backward: 25 },
      ),
      road(
        [
          [-75.62, 39.7102],
          [-75.61, 39.7102],
        ],
        { forward: 55, backward: 55 },
      ),
    ]);
    expect(nearestLimit(pack, 39.71004, -75.615)?.mph).toBe(25);
    expect(nearestLimit(pack, 39.71016, -75.615)?.mph).toBe(55);
  });

  it('uses the heading to pick the direction-specific limit', () => {
    // Drawn west to east.
    const { pack } = build([
      road(
        [
          [-75.62, 39.71],
          [-75.61, 39.71],
        ],
        { forward: 45, backward: 35 },
      ),
    ]);
    expect(nearestLimit(pack, 39.71, -75.615, 90)).toMatchObject({ mph: 45, direction: 'forward' });
    expect(nearestLimit(pack, 39.71, -75.615, 270)).toMatchObject({
      mph: 35,
      direction: 'backward',
    });
    // No heading: the lower of the two.
    expect(nearestLimit(pack, 39.71, -75.615)).toMatchObject({ mph: 35, direction: 'unknown' });
  });

  it('skips the oneway carriageway going the other way', () => {
    // Divided highway: eastbound drawn west->east at 39.7100, westbound drawn east->west 15 m north.
    const { pack } = build([
      road(
        [
          [-75.62, 39.71],
          [-75.61, 39.71],
        ],
        { oneway: true, forward: 65, backward: 65 },
      ),
      road(
        [
          [-75.61, 39.71015],
          [-75.62, 39.71015],
        ],
        { oneway: true, forward: 55, backward: 55 },
      ),
    ]);
    // Standing right on the eastbound lanes but heading west: the westbound road wins.
    expect(nearestLimit(pack, 39.71001, -75.615, 270)?.mph).toBe(55);
    expect(nearestLimit(pack, 39.71001, -75.615, 90)?.mph).toBe(65);
  });

  it('prefers the road lined up with the heading at an intersection', () => {
    const { pack } = build([
      road(
        [
          [-75.62, 39.71],
          [-75.61, 39.71],
        ],
        { forward: 40, backward: 40 },
      ), // east-west
      road(
        [
          [-75.615, 39.705],
          [-75.615, 39.715],
        ],
        { forward: 25, backward: 25 },
      ), // north-south
    ]);
    // 3 m east of the crossing: the north-south street is closer, but we're heading east.
    expect(nearestLimit(pack, 39.71001, -75.61496, 90)?.mph).toBe(40);
    expect(nearestLimit(pack, 39.71001, -75.61496, 0)?.mph).toBe(25);
  });

  it('gives each decoded road its bounding box in e5 units', () => {
    const { pack } = build([
      road([
        [-75.62, 39.71],
        [-75.61, 39.712],
        [-75.615, 39.705],
      ]),
    ]);
    expect(decodeAll(pack)[0]).toMatchObject({
      minX: -7562000,
      maxX: -7561000,
      minY: 3970500,
      maxY: 3971200,
    });
  });

  it('with maxHeadingOffDeg, ignores roads crossing the direction of travel', () => {
    // Only the north-south street is in the pack (the east-west one the driver is on is untagged).
    const { pack } = build([
      road(
        [
          [-75.615, 39.705],
          [-75.615, 39.715],
        ],
        { forward: 25, backward: 25 },
      ),
    ]);
    // 5 m east of it, heading east along the untagged street.
    expect(nearestLimit(pack, 39.71, -75.61494, 90)?.mph).toBe(25);
    expect(nearestLimit(pack, 39.71, -75.61494, 90, { maxHeadingOffDeg: 30 })).toBeNull();
    // Heading north, lined up with it: found.
    expect(nearestLimit(pack, 39.71, -75.61494, 5, { maxHeadingOffDeg: 30 })?.mph).toBe(25);
    // Without a heading the option does nothing.
    expect(nearestLimit(pack, 39.71, -75.61494, undefined, { maxHeadingOffDeg: 30 })?.mph).toBe(25);
  });

  it('reports an unknown direction limit as null', () => {
    const { pack } = build([
      road(
        [
          [-75.62, 39.71],
          [-75.61, 39.71],
        ],
        { forward: 45, backward: LIMIT_UNKNOWN },
      ),
    ]);
    expect(nearestLimit(pack, 39.71, -75.615, 270)).toMatchObject({
      mph: null,
      limit: LIMIT_UNKNOWN,
    });
    expect(nearestLimit(pack, 39.71, -75.615)?.mph).toBe(45);
  });
});
