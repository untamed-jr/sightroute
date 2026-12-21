import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPack } from '../src/build';
import { decodeAll, nearestLimit, openPack } from '../src/decode';
import { estimateUs, formatSummary, type StateReport } from '../src/summary';

// Real `osmium export -f geojsonseq` output (osmium 1.16) of tests/fixtures/sample.osm, made with
// the same tags-filter and export options the CLI uses.
const lines = readFileSync(new URL('./fixtures/sample.geojsonseq', import.meta.url), 'utf8').split(
  '\n',
);

describe('buildPack on osmium output', () => {
  it('keeps only road classes with a limit and counts the rest for coverage', async () => {
    const { bytes, stats } = await buildPack(lines, { state: 'fixture' });
    expect(stats.ways).toMatchObject({
      read: 8,
      kept: 5, // motorway, roundabout, tagged service, directional secondary, bare tertiary
      skippedArea: 1,
      noLimit: 2, // untagged residential and service
      directional: 1,
      unitAssumed: 1,
    });
    expect(stats.forms).toMatchObject({ mph: 5, bare: 1, implicit: 0 });
    expect(stats.formSamples.bare).toEqual(['30']);
    expect(stats.coverage.residential.withLimitM).toBe(0);
    expect(stats.coverage.residential.lengthM).toBeGreaterThan(1500);
    expect(stats.coverage.motorway.withLimitM).toBe(stats.coverage.motorway.lengthM);
    expect(stats.coverage.service.waysWithLimit).toBe(1);
    expect(stats.coverage.service.ways).toBe(2);
    expect(stats.pack.rawBytes).toBe(bytes.length);

    const pack = openPack(bytes);
    expect(new Set(decodeAll(pack).map((r) => r.roadClass))).toEqual(
      new Set(['motorway', 'primary', 'service', 'secondary', 'tertiary']),
    );
    expect(nearestLimit(pack, 39.705, -75.6, 0)?.mph).toBe(65);
    expect(nearestLimit(pack, 39.76, -75.557, 90)?.mph).toBe(45);
    expect(nearestLimit(pack, 39.76, -75.557, 270)?.mph).toBe(35);
    expect(nearestLimit(pack, 39.745, -75.555)?.road.unitAssumed).toBe(true);
    // The untagged residential street is not in the pack.
    expect(nearestLimit(pack, 39.7, -75.585)).toBeNull();
  });

  it('accepts record-separator prefixed lines and reverses oneway=-1 ways', async () => {
    const feature = {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-75.61, 39.71],
          [-75.62, 39.71],
        ],
      },
      properties: { highway: 'primary', oneway: '-1', maxspeed: '40 mph' },
    };
    const { bytes } = await buildPack([`\x1e${JSON.stringify(feature)}`], { state: 'x' });
    const [r] = decodeAll(openPack(bytes));
    // Drawn east->west but travelled west->east: stored west->east.
    expect([...(r?.coords ?? [])]).toEqual([-7562000, 3971000, -7561000, 3971000]);
    expect(nearestLimit(openPack(bytes), 39.71, -75.615, 90)?.mph).toBe(40);
    expect(nearestLimit(openPack(bytes), 39.71, -75.615, 270)).toBeNull();
  });

  it('simplifies the geometry it packs', async () => {
    const coords: Array<[number, number]> = [];
    for (let i = 0; i <= 50; i++) coords.push([-75.62 + i * 0.0001, 39.71]);
    const feature = {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: { highway: 'residential', maxspeed: '25 mph' },
    };
    const { stats } = await buildPack([JSON.stringify(feature)], { state: 'x' });
    expect(stats.pack).toMatchObject({ pointsBeforeSimplify: 51, pointsSimplified: 2, points: 2 });
  });
});

describe('summary', () => {
  async function report(state: string, pbf: number): Promise<StateReport> {
    const { stats } = await buildPack(lines, { state });
    return { ...stats, inputPbfBytes: pbf, gzipBytes: 100, brotliBytes: 80 };
  }

  it('scales the sampled states by the US extract size', async () => {
    const est = estimateUs([await report('a', 1000), await report('b', 3000)], 40_000);
    expect(est).toMatchObject({ scale: 10, gzipBytes: 2000, brotliBytes: 1600, keptRoads: 100 });
    expect(estimateUs([await report('a', 1000)], null)).toBeNull();
  });

  it('prints the size, coverage and form tables', async () => {
    const md = formatSummary([await report('delaware', 1000)], 40_000);
    expect(md).toContain('| delaware | 1000 B | 8 | 5 |');
    expect(md).toContain('### Coverage');
    expect(md).toContain('| 0.0% of 2 km |');
    expect(md).toContain('- delaware bare: `30`');
    expect(md).toContain('gzip -9: **3.9 KB**');
    expect(md).toContain('Per GB of input .pbf');
    expect(formatSummary([await report('x', 1)], null)).toContain('size unavailable');
  });
});
