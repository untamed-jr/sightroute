/* eslint-disable no-console -- a command-line diagnostic whose output is the point. */
/**
 * Diagnostic for the Privacy route: runs core's real planner against the deployed relay and prints
 * what each round sent and got back. Run by .github/workflows/privacy-route-diagnose.yml.
 *
 * Prints only public data: the fixed public test points below, camera positions from the
 * published OpenStreetMap dataset, and route summaries. Never prints the relay token.
 */
import {
  buildValhallaRequest,
  camerasOnRoute,
  CameraIndex,
  decodeDataset,
  haversineMeters,
  parseValhallaResponse,
  planRoutes,
  projectToSegment,
  type CompactDataset,
  type LatLng,
  type Route,
  type RouteProvider,
  type RouteRequest,
} from '@sightroute/core';

const RELAY = (process.env.RELAY_URL ?? '').replace(/\/+$/, '');
const TOKEN = process.env.RELAY_TOKEN ?? '';
const DATA = 'https://sightroute.app/data/cameras.v1.json';

/** Public landmarks only. */
const TRIPS: { name: string; from: LatLng; to: LatLng }[] = [
  {
    name: 'Glendale Galleria -> Moorpark St, Sherman Oaks',
    from: { lat: 34.146, lon: -118.256 },
    to: { lat: 34.1508, lon: -118.4223 },
  },
  {
    name: 'Glendale Galleria -> San Diego (long trip)',
    from: { lat: 34.146, lon: -118.256 },
    to: { lat: 32.7157, lon: -117.1611 },
  },
];

const fmt = (p: LatLng): string => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
const parse = (s: string): LatLng => {
  const [lat, lon] = s.split(',').map(Number);
  return { lat: lat!, lon: lon! };
};

let calls = 0;
let INDEX: CameraIndex | undefined;
const provider: RouteProvider = {
  async route(req: RouteRequest): Promise<Route[]> {
    calls++;
    const started = Date.now();
    const res = await fetch(`${RELAY}/v1/route`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'X-Sightroute-Client': TOKEN,
      },
      body: JSON.stringify(buildValhallaRequest(req)),
    });
    const body: unknown = await res.json();
    const ms = Date.now() - started;
    if (!res.ok) {
      console.log(
        `  call ${calls}: excludes=${req.excludeLocations?.length ?? 0} FAILED after ${ms} ms: ` +
          `HTTP ${res.status} ${JSON.stringify(body)}`,
      );
      throw new Error(`relay ${res.status} ${JSON.stringify(body)}`);
    }
    console.log(`  call ${calls}: answered in ${ms} ms`);
    const routes = parseValhallaResponse(body);
    const excluded = new Set((req.excludeLocations ?? []).map(fmt));
    for (const r of routes) {
      const hits = camerasOnRoute(r.shape, INDEX!, { types: ['alpr', 'speed', 'red_light'] });
      console.log(
        `    -> ${hits.length} camera(s): ` +
          hits
            .map(
              (h) =>
                `${fmt(h.camera)}${[...excluded].some((p) => haversineMeters(parse(p), h.camera) < 30) ? ' [EXCLUDED NEARBY]' : ''}`,
            )
            .join('; '),
      );
    }
    console.log(
      `  call ${calls}: excludes=${req.excludeLocations?.length ?? 0} -> ${routes.length} route(s): ` +
        routes
          .map((r) => `${Math.round(r.durationSeconds)}s/${Math.round(r.distanceMeters)}m`)
          .join(', '),
    );
    return routes;
  },
};

function describeHits(label: string, route: Route, index: CameraIndex): void {
  const hits = camerasOnRoute(route.shape, index, { types: ['alpr', 'speed', 'red_light'] });
  console.log(`  ${label}: ${hits.length} ALPR camera(s) on route`);
  for (const h of hits) {
    const a = route.shape[h.shapeIndex]!;
    const b = route.shape[Math.min(h.shapeIndex + 1, route.shape.length - 1)]!;
    const proj = projectToSegment(h.camera, a, b);
    const fromStart = haversineMeters(route.shape[0]!, h.camera);
    console.log(
      `    camera ${fmt(h.camera)} offset ${proj.distanceMeters.toFixed(1)} m from route line, ` +
        `${Math.round(h.distanceAlongMeters)} m along, ${Math.round(fromStart)} m from start, ` +
        `on-road point ${fmt(proj.point)}`,
    );
  }
}

async function main(): Promise<void> {
  if (!RELAY || !TOKEN) throw new Error('RELAY_URL and RELAY_TOKEN must be set');
  const data = (await (await fetch(DATA)).json()) as CompactDataset;
  const { cameras } = decodeDataset(data);
  const index = new CameraIndex(cameras);
  INDEX = index;
  console.log(`dataset: ${index.size} cameras`);

  console.log('\n== Hypothesis: excluding a point on the road at the start breaks routing');
  const start = { lat: 34.15362, lon: -118.25794 }; // on-road point beside a mapped camera
  for (const offset of [0, 0.0003, 0.001]) {
    try {
      calls = 0;
      await provider.route({
        origin: { lat: start.lat - offset, lon: start.lon },
        destination: { lat: 34.1508, lon: -118.4223 },
        excludeLocations: [start],
      });
      console.log(`  origin ${Math.round(offset * 111000)} m before the excluded point: OK`);
    } catch (err) {
      console.log(
        `  origin ${Math.round(offset * 111000)} m before the excluded point: ` +
          (err instanceof Error ? err.message : String(err)),
      );
    }
  }

  for (const trip of TRIPS) {
    console.log(`\n== ${trip.name}`);
    calls = 0;
    const req: RouteRequest = { origin: trip.from, destination: trip.to };
    for (const maxRounds of [6]) {
      console.log(`  -- maxRounds ${maxRounds}`);
      calls = 0;
      const plan = await planRoutes(provider, req, index, {
        privacy: true,
        avoidTypes: ['alpr', 'speed', 'red_light'],
        maxRounds,
      });
      console.log(
        `  plan: ${plan.routes.length} route(s), baseline ${plan.baselineCameraCount}, ` +
          `recommended has ${plan.unavoidableCount}, degraded=${plan.degraded ?? false}`,
      );
      const rec = plan.routes.find((r) => r.id === plan.recommendedId)!;
      describeHits('recommended', rec, index);
    }
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
