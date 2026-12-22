import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFailoverState } from '../src/failover';
import worker, { type Env } from '../src/index';
import { trafficModelAt } from '../src/traffic';
import routeFixture from './fixtures/geoapify-route.json';

const LA = 'America/Los_Angeles';
/** Tuesday 2026-12-22 at this hour in Los Angeles (UTC-8). */
const tuesday = (hour: number, minute = 0) => Date.UTC(2026, 11, 22, hour + 8, minute);

describe('trafficModelAt', () => {
  it('is rush-hour traffic on weekday mornings and afternoons, local time', () => {
    expect(trafficModelAt(tuesday(5, 59), LA)).toBe('free_flow');
    expect(trafficModelAt(tuesday(6), LA)).toBe('approximated');
    expect(trafficModelAt(tuesday(9, 59), LA)).toBe('approximated');
    expect(trafficModelAt(tuesday(10), LA)).toBe('free_flow');
    expect(trafficModelAt(tuesday(15), LA)).toBe('approximated');
    expect(trafficModelAt(tuesday(18, 59), LA)).toBe('approximated');
    expect(trafficModelAt(tuesday(19), LA)).toBe('free_flow');
    // The same moment, 5 pm in Los Angeles, is 8 pm in New York.
    expect(trafficModelAt(tuesday(17), 'America/New_York')).toBe('free_flow');
  });

  it('is empty roads at the weekend, and without a usable time zone', () => {
    expect(trafficModelAt(Date.UTC(2026, 11, 27, 1), LA)).toBe('free_flow'); // Saturday 5 pm
    expect(trafficModelAt(tuesday(17), undefined)).toBe('free_flow');
    expect(trafficModelAt(tuesday(17), 'Nowhere/Nothing')).toBe('free_flow');
  });
});

describe('/v1/route', () => {
  const env = {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: 'https://api.geoapify.com',
    UPSTREAM_API_KEY: 'key',
    APP_TOKEN: 'app',
    RL: { limit: async () => ({ success: true }) },
    RL_COSTLY: { limit: async () => ({ success: true }) },
  } as unknown as Env;
  const asked: URL[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    resetFailoverState();
    asked.length = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(new URL(url));
      return new Response(JSON.stringify(routeFixture));
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function route(now: number, extra: object = {}): Promise<string | null> {
    vi.setSystemTime(now);
    const request = new Request('https://relay.example/v1/route', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Sightroute-Client': 'app' },
      body: JSON.stringify({
        locations: [
          { lat: 34.0739, lon: -118.24, type: 'break' },
          { lat: 34.0101, lon: -118.4962, type: 'break' },
        ],
        costing: 'auto',
        ...extra,
      }),
    });
    Object.defineProperty(request, 'cf', { value: { timezone: LA } });
    const answer = await worker.fetch(request as never, env);
    expect(answer.status).toBe(200);
    return asked[asked.length - 1]!.searchParams.get('traffic');
  }

  it('asks for rush-hour traffic by local time, or the model the request names', async () => {
    expect(await route(tuesday(17))).toBe('approximated');
    expect(await route(tuesday(12))).toBeNull();
    expect(await route(tuesday(17), { traffic: 'free_flow' })).toBeNull();
    expect(await route(tuesday(12), { traffic: 'approximated' })).toBe('approximated');
    expect(await route(tuesday(12), { traffic: 'live' })).toBeNull();
  });
});
