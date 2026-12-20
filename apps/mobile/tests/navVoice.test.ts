import { describe, expect, it, jest } from '@jest/globals';
import type { Maneuver, Route, RouteProgress } from '@sightroute/core';

import { navStrings } from '../src/i18n/nav';
import { bannerManeuver, createGuidanceAnnouncer } from '../src/nav/guidance';
import { eastRouteWithStops } from './navFixtures';
import { cameraVoiceLine } from '../src/nav/voice';

jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined) }));

describe('cameraVoiceLine', () => {
  it('says an ALPR at 152 m in imperial exactly as specified', () => {
    expect(cameraVoiceLine('alpr', 152, 'imperial')).toBe('License plate camera ahead, 500 feet');
  });

  it('names each camera type and follows the units setting', () => {
    expect(cameraVoiceLine('speed', 800, 'imperial')).toBe('Speed camera ahead, half a mile');
    expect(cameraVoiceLine('red_light', 300, 'metric')).toBe('Red light camera ahead, 300 meters');
  });
});

function maneuver(partial: Partial<Maneuver>): Maneuver {
  return {
    type: 'right',
    instruction: 'Turn right onto Main Street.',
    streetNames: ['Main Street'],
    beginShapeIndex: 0,
    endShapeIndex: 1,
    lengthMeters: 1000,
    timeSeconds: 60,
    ...partial,
  };
}

const route: Route = {
  id: 'r',
  shape: [
    { lat: 0, lon: 0 },
    { lat: 0, lon: 0.1 },
  ],
  distanceMeters: 11000,
  durationSeconds: 600,
  summary: '',
  maneuvers: [
    maneuver({ type: 'depart', instruction: 'Drive east on First Street.' }),
    maneuver({ verbalPre: 'Turn right onto Main Street.' }),
    maneuver({ type: 'arrive', instruction: 'You have arrived at your destination.' }),
  ],
};

function progress(maneuverIndex: number, distanceToManeuverMeters: number, along = 500) {
  return {
    shapeIndex: 0,
    snapped: { lat: 0, lon: 0 },
    offsetMeters: 0,
    distanceAlongMeters: along,
    remainingMeters: 5000,
    remainingSeconds: 300,
    maneuverIndex,
    distanceToManeuverMeters,
  } satisfies RouteProgress;
}

describe('guidance announcer', () => {
  it('speaks the departure instruction first', () => {
    const a = createGuidanceAnnouncer();
    expect(a.next(route, progress(1, 3000, 0), 0, 'imperial')).toEqual({
      text: 'Drive east on First Street.',
      maneuverIndex: 0,
    });
  });

  it('in town: announces at 400 m with the distance, then at 100 m, once each', () => {
    const a = createGuidanceAnnouncer();
    a.next(route, progress(1, 3000, 0), 10, 'imperial');
    expect(a.next(route, progress(1, 900), 10, 'imperial')).toBeNull();
    expect(a.next(route, progress(1, 400), 10, 'imperial')?.text).toBe(
      'In a quarter mile, turn right onto Main Street.',
    );
    expect(a.next(route, progress(1, 300), 10, 'imperial')).toBeNull();
    expect(a.next(route, progress(1, 95), 10, 'imperial')).toEqual({
      text: 'Turn right onto Main Street.',
      maneuverIndex: 1,
    });
    expect(a.next(route, progress(1, 40), 10, 'imperial')).toBeNull();
  });

  it('on the highway: announces at about 2 km and again at 500 m', () => {
    const a = createGuidanceAnnouncer();
    a.next(route, progress(1, 5000, 0), 30, 'metric');
    expect(a.next(route, progress(1, 2500), 30, 'metric')).toBeNull();
    expect(a.next(route, progress(1, 1990), 30, 'metric')?.text).toBe(
      'In 2 kilometers, turn right onto Main Street.',
    );
    expect(a.next(route, progress(1, 1000), 30, 'metric')).toBeNull();
    expect(a.next(route, progress(1, 480), 30, 'metric')?.text).toBe(
      'Turn right onto Main Street.',
    );
  });

  it('speaks only the nearest cue when a turn first appears close by', () => {
    const a = createGuidanceAnnouncer();
    a.next(route, progress(1, 3000, 0), 10, 'imperial');
    expect(a.next(route, progress(1, 80), 10, 'imperial')?.text).toBe(
      'Turn right onto Main Street.',
    );
    expect(a.next(route, progress(1, 60), 10, 'imperial')).toBeNull();
  });

  it('announces the arrival ahead of time but leaves the final line to arrival itself', () => {
    const a = createGuidanceAnnouncer();
    a.next(route, progress(1, 3000, 0), 10, 'imperial');
    expect(a.next(route, progress(2, 390), 10, 'imperial')?.text).toBe(
      'Your destination is a quarter mile ahead.',
    );
    expect(a.next(route, progress(2, 90), 10, 'imperial')).toBeNull();
  });

  it('calls an arrival before the last one a stop', () => {
    const withStop: Route = {
      ...route,
      maneuvers: [
        maneuver({ type: 'depart', instruction: 'Drive east on First Street.' }),
        maneuver({ type: 'arrive', instruction: 'Your destination is on the right.' }),
        maneuver({ type: 'depart', instruction: 'Drive east on First Street.' }),
        maneuver({ type: 'arrive', instruction: 'You have arrived at your destination.' }),
      ],
    };
    const a = createGuidanceAnnouncer();
    a.next(withStop, progress(1, 3000, 0), 10, 'imperial');
    expect(a.next(withStop, progress(1, 390), 10, 'imperial')?.text).toBe(
      'Your stop is a quarter mile ahead.',
    );
    expect(a.next(withStop, progress(1, 90), 10, 'imperial')).toBeNull();
    expect(a.next(withStop, progress(3, 390), 10, 'imperial')?.text).toBe(
      'Your destination is a quarter mile ahead.',
    );
  });

  it('starts over after reset', () => {
    const a = createGuidanceAnnouncer();
    a.next(route, progress(1, 3000, 0), 10, 'imperial');
    a.next(route, progress(1, 400), 10, 'imperial');
    a.reset();
    expect(a.next(route, progress(1, 3000, 0), 10, 'imperial')?.maneuverIndex).toBe(0);
    expect(a.next(route, progress(1, 400), 10, 'imperial')).not.toBeNull();
  });
});

describe('bannerManeuver', () => {
  const route = eastRouteWithStops([500, 1000, 1500]);
  const stops = [{ name: 'Gas' }, { name: 'Cafe' }, { name: 'Park' }];
  const title = (index: number, tripStops = stops) =>
    bannerManeuver(route, index, tripStops)?.instruction;

  it('titles each arrival before the last with its own stop, counted from the destination', () => {
    // Maneuvers: depart, arrive (Gas), depart, arrive (Cafe), depart, arrive (Park), depart, arrive.
    expect(title(1)).toBe('Stop: Gas');
    expect(title(3)).toBe('Stop: Cafe');
    expect(title(5)).toBe('Stop: Park');
    expect(title(7)).toBe('You have arrived at your destination.');
    expect(title(0)).toBe('Drive east on First Street.');
  });

  it('keeps the right names after a reroute planned through the stops still ahead', () => {
    // Rerouted after Gas: the new route has Cafe and Park left, and the trip still lists all 3.
    const rerouted = eastRouteWithStops([500, 1000]);
    expect(bannerManeuver(rerouted, 1, stops)?.instruction).toBe('Stop: Cafe');
    expect(bannerManeuver(rerouted, 3, stops)?.instruction).toBe('Stop: Park');
  });

  it('says "Your stop" when the stop is not known', () => {
    expect(title(1, [])).toBe(navStrings.banner.arrivingAtStop());
  });
});
