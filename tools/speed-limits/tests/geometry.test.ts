import { describe, expect, it } from 'vitest';
import { lineLengthM, M_PER_DEG, simplify, type LonLat } from '../src/geometry';

describe('lineLengthM', () => {
  it('measures a degree of latitude', () => {
    expect(
      lineLengthM([
        [0, 0],
        [0, 1],
      ]),
    ).toBeCloseTo(M_PER_DEG, 3);
  });

  it('scales longitude by cos(latitude)', () => {
    expect(
      lineLengthM([
        [0, 60],
        [1, 60],
      ]),
    ).toBeCloseTo(M_PER_DEG / 2, -1);
  });
});

describe('simplify', () => {
  const lat = 39.7;
  const mToLat = (m: number) => m / M_PER_DEG;
  const mToLon = (m: number) => m / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));

  it('drops points within the tolerance of the line', () => {
    const line: LonLat[] = [];
    for (let i = 0; i <= 100; i++) line.push([-75.6 + mToLon(i * 10), lat + mToLat(i % 2 ? 2 : 0)]);
    const out = simplify(line, 5);
    expect(out).toEqual([line[0], line[100]]);
  });

  it('keeps a corner beyond the tolerance', () => {
    const line: LonLat[] = [
      [-75.6, lat],
      [-75.6 + mToLon(500), lat + mToLat(1)],
      [-75.6 + mToLon(1000), lat],
      [-75.6 + mToLon(1000), lat + mToLat(400)],
    ];
    const out = simplify(line, 5);
    expect(out).toEqual([line[0], line[2], line[3]]);
  });

  it('keeps a point just over the tolerance and drops one just under, in metres', () => {
    const at = (offset: number): LonLat[] => [
      [-75.6, lat],
      [-75.6 + mToLon(100), lat + mToLat(offset)],
      [-75.6 + mToLon(200), lat],
    ];
    expect(simplify(at(5.5), 5)).toHaveLength(3);
    expect(simplify(at(4.5), 5)).toHaveLength(2);
  });

  it('keeps a closed loop open at its shared endpoint', () => {
    const loop: LonLat[] = [
      [-75.55, 39.73],
      [-75.549, 39.73],
      [-75.549, 39.731],
      [-75.55, 39.731],
      [-75.55, 39.73],
    ];
    expect(simplify(loop, 5)).toEqual(loop);
  });

  it('returns short lines unchanged', () => {
    expect(simplify([[1, 2]], 5)).toEqual([[1, 2]]);
    expect(
      simplify(
        [
          [1, 2],
          [3, 4],
        ],
        5,
      ),
    ).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
});
