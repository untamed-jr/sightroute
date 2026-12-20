import { describe, expect, it } from '@jest/globals';
import type { Camera, CameraType, RouteProgress } from '@sightroute/core';

import type { LiveActivityState } from '../modules/live-activity';
import { liveActivityStateFor, liveActivityText } from '../src/liveActivity/content';
import { setLanguagePreference } from '../src/i18n/language';
import {
  decideUpdate,
  HEARTBEAT_INTERVAL_MS,
  QUIET_UPDATE_INTERVAL_MS,
  STALE_AFTER_SECONDS,
} from '../src/liveActivity/throttle';
import { eastRoute, eastRouteWithStops } from './navFixtures';

const NOON = Date.UTC(2026, 0, 1, 12, 0, 0);

function progress(partial: Partial<RouteProgress> = {}): RouteProgress {
  return {
    shapeIndex: 0,
    snapped: { lat: 0, lon: 0 },
    offsetMeters: 0,
    distanceAlongMeters: 0,
    remainingMeters: 2000,
    remainingSeconds: 720,
    maneuverIndex: 1,
    distanceToManeuverMeters: 480,
    ...partial,
  };
}

function alertFor(type: CameraType, distanceMeters: number) {
  const camera: Camera = { id: `cam-${type}`, type, lat: 0, lon: 0 };
  return { camera, distanceMeters };
}

function routeWithTurn() {
  const route = eastRoute();
  route.maneuvers[1] = {
    ...route.maneuvers[1]!,
    type: 'right',
    instruction: 'Turn right onto Main Street.',
    streetNames: ['Main Street'],
  };
  return route;
}

describe('Live Activity content', () => {
  it('shows the next maneuver, its distance, the arrival time and the time left', () => {
    const state = liveActivityStateFor(
      {
        mode: 'route',
        status: 'active',
        route: routeWithTurn(),
        progress: progress(),
        rerouting: false,
      },
      null,
      'imperial',
      NOON,
    );
    expect(state).toEqual({
      symbol: 'arrow.turn.up.right',
      instruction: 'Turn right onto Main Street',
      distance: '0.3 mi',
      arrivalEpochSeconds: NOON / 1000 + 720,
      remaining: '12 min',
    });
  });

  it('names the stop when the next maneuver is the arrival at one', () => {
    const state = liveActivityStateFor(
      {
        mode: 'route',
        status: 'active',
        route: eastRouteWithStops([1000]),
        progress: progress(),
        rerouting: false,
        tripStops: [{ name: 'Corner Gas' }],
      },
      null,
      'imperial',
      NOON,
    );
    expect(state.instruction).toBe('Stop: Corner Gas');
  });

  it('uses the driver’s units', () => {
    const state = liveActivityStateFor(
      {
        mode: 'route',
        status: 'active',
        route: routeWithTurn(),
        progress: progress(),
        rerouting: false,
      },
      alertFor('speed', 300),
      'metric',
      NOON,
    );
    expect(state.distance).toBe('480 m');
    expect(state.cameraText).toBe('Speed camera in 300 m');
  });

  it('keeps the arrival time on a whole minute so it does not change with every fix', () => {
    const at = (nowMs: number, remainingSeconds: number) =>
      liveActivityStateFor(
        {
          mode: 'route',
          status: 'active',
          route: routeWithTurn(),
          progress: progress({ remainingSeconds }),
          rerouting: false,
        },
        null,
        'imperial',
        nowMs,
      ).arrivalEpochSeconds;
    // A second later and a second closer: the same arrival.
    expect(at(NOON + 1000, 719)).toBe(at(NOON, 720));
    expect(at(NOON, 720)! % 60).toBe(0);
    expect(at(NOON, 790)).toBe(at(NOON, 720)! + 60);
  });

  it('adds a compact camera warning with an SF Symbol while a camera is near', () => {
    const state = liveActivityStateFor(
      {
        mode: 'route',
        status: 'active',
        route: routeWithTurn(),
        progress: progress(),
        rerouting: false,
      },
      alertFor('alpr', 480),
      'imperial',
      NOON,
    );
    expect(state.cameraText).toBe('Plate reader in 0.3 mi');
    expect(state.cameraDistance).toBe('0.3 mi');
    expect(state.cameraSymbol).toBe('camera.viewfinder');
    // The maneuver stays.
    expect(state.instruction).toBe('Turn right onto Main Street');
  });

  it('has no camera fields without a warning', () => {
    const state = liveActivityStateFor(
      {
        mode: 'route',
        status: 'active',
        route: routeWithTurn(),
        progress: progress(),
        rerouting: false,
      },
      null,
      'imperial',
      NOON,
    );
    expect(state).not.toHaveProperty('cameraSymbol');
    expect(state).not.toHaveProperty('cameraText');
  });

  it('says so while rerouting, keeping the arrival time', () => {
    const state = liveActivityStateFor(
      {
        mode: 'route',
        status: 'active',
        route: routeWithTurn(),
        progress: progress(),
        rerouting: true,
      },
      null,
      'imperial',
      NOON,
    );
    expect(state.instruction).toBe('Rerouting…');
    expect(state.distance).toBeUndefined();
    expect(state.remaining).toBe('12 min');
  });

  it('shows that the trip is starting before the first fix', () => {
    const state = liveActivityStateFor(
      { mode: 'route', status: 'starting', route: routeWithTurn(), rerouting: false },
      null,
      'imperial',
      NOON,
    );
    expect(state).toEqual({ symbol: 'location.fill', instruction: 'Finding your location…' });
  });

  it('shows Drive mode with camera warnings and no arrival', () => {
    const state = liveActivityStateFor(
      { mode: 'drive', status: 'active', rerouting: false },
      alertFor('red_light', 100),
      'imperial',
      NOON,
    );
    expect(state.instruction).toBe('Drive mode');
    expect(state.symbol).toBe('car.fill');
    expect(state.arrivalEpochSeconds).toBeUndefined();
    expect(state.cameraText).toBe('Red light camera in 350 ft');
  });

  it('shows the arrival, without a camera warning', () => {
    const state = liveActivityStateFor(
      {
        mode: 'route',
        status: 'arrived',
        route: routeWithTurn(),
        progress: progress(),
        rerouting: false,
      },
      alertFor('alpr', 50),
      'imperial',
      NOON,
    );
    expect(state).toEqual({ symbol: 'mappin.circle.fill', instruction: 'You’ve arrived' });
  });

  it('carries the fixed captions, in the language in use', () => {
    expect(liveActivityText()).toEqual({
      arrivalLabel: 'Arrival',
      staleText: 'Open Sightroute to continue',
    });
    setLanguagePreference('es');
    try {
      expect(liveActivityText()).toEqual({
        arrivalLabel: 'Llegada',
        staleText: 'Abre Sightroute para continuar',
      });
    } finally {
      setLanguagePreference('en');
    }
  });
});

describe('Live Activity update throttling', () => {
  const base: LiveActivityState = {
    symbol: 'arrow.turn.up.right',
    instruction: 'Turn right onto Main Street',
    distance: '0.3 mi',
    arrivalEpochSeconds: 1000,
    remaining: '12 min',
  };
  const sent = { state: base, sentAtMs: 0 };

  it('sends nothing when nothing changed', () => {
    expect(decideUpdate(sent, { ...base }, 1000)).toBe('none');
    expect(decideUpdate(sent, { ...base }, HEARTBEAT_INTERVAL_MS - 1)).toBe('none');
  });

  it('sends a new maneuver at once', () => {
    const next = {
      ...base,
      symbol: 'arrow.turn.up.left',
      instruction: 'Turn left onto Oak Avenue',
    };
    expect(decideUpdate(sent, next, 1)).toBe('now');
    expect(decideUpdate(sent, { ...base, instruction: 'Rerouting…' }, 1)).toBe('now');
  });

  it('sends a camera warning at once when it starts and when it ends', () => {
    const warned: LiveActivityState = {
      ...base,
      cameraSymbol: 'camera.viewfinder',
      cameraText: 'Plate reader in 0.3 mi',
      cameraDistance: '0.3 mi',
    };
    expect(decideUpdate(sent, warned, 1)).toBe('now');
    expect(decideUpdate({ state: warned, sentAtMs: 0 }, base, 1)).toBe('now');
  });

  it('holds back a new distance until the quiet interval has passed', () => {
    const closer = { ...base, distance: '0.2 mi' };
    expect(decideUpdate(sent, closer, QUIET_UPDATE_INTERVAL_MS - 1)).toBe('later');
    expect(decideUpdate(sent, closer, QUIET_UPDATE_INTERVAL_MS)).toBe('now');
  });

  it('treats the arrival minute, the time left and a warning’s distance like a distance', () => {
    const changes: LiveActivityState[] = [
      { ...base, arrivalEpochSeconds: 1060 },
      { ...base, remaining: '11 min' },
    ];
    for (const next of changes) {
      expect(decideUpdate(sent, next, 100)).toBe('later');
      expect(decideUpdate(sent, next, QUIET_UPDATE_INTERVAL_MS)).toBe('now');
    }
    const warned: LiveActivityState = {
      ...base,
      cameraSymbol: 'speedometer',
      cameraText: 'Speed camera in 0.3 mi',
      cameraDistance: '0.3 mi',
    };
    const nearer = { ...warned, cameraText: 'Speed camera in 0.2 mi', cameraDistance: '0.2 mi' };
    expect(decideUpdate({ state: warned, sentAtMs: 0 }, nearer, 100)).toBe('later');
  });

  it('repeats unchanged content as a heartbeat, well inside the stale time', () => {
    expect(decideUpdate(sent, { ...base }, HEARTBEAT_INTERVAL_MS)).toBe('now');
    expect(HEARTBEAT_INTERVAL_MS * 2).toBeLessThan(STALE_AFTER_SECONDS * 1000);
  });
});
