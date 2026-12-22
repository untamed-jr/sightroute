import { describe, expect, it, jest } from '@jest/globals';
import {
  CameraIndex,
  type Camera,
  type ManeuverType,
  type PlannedRoutes,
  type RouteProgress,
} from '@sightroute/core';

import { cameraAlertFor, CAMERA_ALERT_SECONDS } from '../src/carplay/alerts';
import { guidanceFor, instructionVariants, maneuverSymbol } from '../src/carplay/maneuvers';
import { pannedCenter, PAN_STEP_FRACTION, type MapViewport } from '../src/carplay/mapMoves';
import {
  MAX_LIST_RECENTS,
  placesList,
  routeChoiceFor,
  tripPreviewFor,
} from '../src/carplay/summaries';
import { MAX_ZOOM_OFFSET, MIN_ZOOM_OFFSET, useCarPlayUi } from '../src/carplay/uiStore';
import { DEG_PER_METER, eastRoute, eastRouteWithStops, planOf } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const NOW = new Date(2026, 0, 5, 17, 0, 0);

function camera(id: string, eastMeters: number, type: Camera['type'] = 'alpr'): Camera {
  return { id, type, lat: 0, lon: eastMeters * DEG_PER_METER } as Camera;
}

function progressAt(
  maneuverIndex: number,
  distanceToManeuverMeters: number,
  remainingMeters: number,
  remainingSeconds: number,
): RouteProgress {
  return {
    maneuverIndex,
    distanceToManeuverMeters,
    remainingMeters,
    remainingSeconds,
  } as RouteProgress;
}

describe('maneuvers', () => {
  it('has a symbol for every maneuver type', () => {
    const types: ManeuverType[] = [
      'depart',
      'arrive',
      'straight',
      'slight_left',
      'left',
      'sharp_left',
      'slight_right',
      'right',
      'sharp_right',
      'uturn',
      'merge',
      'ramp',
      'exit',
      'roundabout',
      'fork',
      'other',
    ];
    for (const type of types) expect(maneuverSymbol(type)).toMatch(/^[a-z0-9.]+$/);
    expect(maneuverSymbol('left')).toBe('arrow.turn.up.left');
    expect(maneuverSymbol('right')).toBe('arrow.turn.up.right');
  });

  it('offers the street alone as the short instruction', () => {
    const route = eastRoute();
    expect(instructionVariants(route.maneuvers[0]!)).toEqual([
      'Drive east on First Street',
      'First Street',
    ]);
    expect(instructionVariants(route.maneuvers[1]!)).toEqual([
      'You have arrived at your destination',
    ]);
  });

  it('builds guidance: next maneuver counting down, the one after, and the trip', () => {
    const route = eastRoute('east', 2000);
    const guidance = guidanceFor(route, progressAt(1, 400, 400, 43), 'imperial', [], 30_000);
    expect(guidance.maneuvers).toHaveLength(1);
    expect(guidance.maneuvers[0]).toMatchObject({
      key: 'east:1',
      symbol: 'mappin.circle.fill',
      distance: { value: 0.2, unit: 'miles' },
    });
    expect(guidance.trip).toEqual({ distance: { value: 0.2, unit: 'miles' }, timeSeconds: 60 });

    const metric = guidanceFor(route, progressAt(0, 0, 2000, 200), 'metric', [], 0);
    expect(metric.maneuvers.map((m) => m.key)).toEqual(['east:0', 'east:1']);
    expect(metric.maneuvers[1]!.distance).toEqual({ value: 2, unit: 'kilometers' });
    expect(metric.trip.timeSeconds).toBe(180);
  });

  it('titles the arrival at a stop with the stop, and the final one as the router does', () => {
    const route = eastRouteWithStops([1000]);
    const atStop = guidanceFor(route, progressAt(1, 300, 1300, 130), 'imperial', [
      { name: 'Corner Gas' },
    ]);
    expect(atStop.maneuvers[0]!.instructionVariants).toEqual(['Stop: Corner Gas']);
    const atEnd = guidanceFor(route, progressAt(3, 300, 300, 30), 'imperial');
    expect(atEnd.maneuvers[0]!.instructionVariants).toEqual([
      'You have arrived at your destination',
    ]);
  });

  it('gives the same guidance for fixes a driver could not tell apart', () => {
    const route = eastRoute('east', 2000);
    const a = guidanceFor(route, progressAt(1, 401, 401, 41), 'imperial');
    const b = guidanceFor(route, progressAt(1, 399, 399, 40), 'imperial');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('route choices', () => {
  const privacy = eastRoute('privacy', 2400);
  const fast = { ...eastRoute('fast', 2000), cameraCount: 2 };
  const plan: PlannedRoutes = {
    routes: [fast, privacy],
    recommendedId: 'privacy',
    mode: 'privacy',
    avoidedCount: 2,
    unavoidableCount: 0,
    baselineCameraCount: 2,
  };
  const index = new CameraIndex([]);

  it('names the Privacy route and says what it avoids, in the phone’s words', () => {
    const choice = routeChoiceFor(privacy, plan, index, ['alpr'], 'imperial', NOW);
    expect(choice.id).toBe('privacy');
    expect(choice.summaryVariants).toEqual(['Privacy route']);
    expect(choice.additionalInformationVariants[0]).toBe(
      'Avoids 2 of 2 cameras · +1 min · No cameras',
    );
    expect(choice.additionalInformationVariants).toContain('Avoids 2 of 2 cameras · +1 min');
    expect(choice.selectionSummaryVariants[0]).toBe('No cameras · Arrive 5:04 PM');
    expect(choice.distance).toEqual({ value: 1.5, unit: 'miles' });
    expect(choice.timeSeconds).toBe(240);
  });

  it('names the fastest route and counts the cameras on it', () => {
    const withCameras = new CameraIndex([camera('a', 500), camera('b', 900)]);
    const choice = routeChoiceFor(fast, plan, withCameras, ['alpr'], 'imperial', NOW);
    expect(choice.summaryVariants).toEqual(['Fastest']);
    expect(choice.additionalInformationVariants).toEqual(['2 cameras']);
  });

  it('makes no camera claims without camera data', () => {
    const choice = routeChoiceFor(privacy, plan, null, ['alpr'], 'imperial', NOW);
    expect(choice.summaryVariants).toEqual(['Via First Street']);
    expect(choice.additionalInformationVariants).toEqual(['Camera data unavailable']);
    expect(JSON.stringify(choice)).not.toMatch(/Avoids|Privacy route/);
  });

  it('says the search did not finish instead of what cannot be avoided', () => {
    const degraded: PlannedRoutes = {
      ...plan,
      avoidedCount: 0,
      unavoidableCount: 2,
      degraded: true,
      degradedReason: 'network',
    };
    const choice = routeChoiceFor(privacy, degraded, index, ['alpr'], 'imperial', NOW);
    expect(choice.additionalInformationVariants[0]).toMatch(
      /^Couldn’t finish finding a Privacy route/,
    );
    expect(JSON.stringify(choice)).not.toMatch(/can’t be avoided|Avoids/);
  });

  it('puts the recommended route first in the trip preview', () => {
    const place = { id: 'p', name: 'Library', label: 'Library, Main St', lat: 0, lon: 0.02 };
    const trip = tripPreviewFor({
      id: 'preview:1',
      plan,
      destination: place,
      origin: { lat: 0, lon: 0 },
      index,
      alertTypes: ['alpr'],
      units: 'imperial',
      now: NOW,
    });
    expect(trip.choices.map((c) => c.id)).toEqual(['privacy', 'fast']);
    expect(trip).toMatchObject({
      id: 'preview:1',
      destinationName: 'Library',
      destination: { lat: 0, lon: 0.02 },
      startTitle: 'Go',
    });
  });

  it('offers a single route when the planner found one', () => {
    const only = planOf(eastRoute());
    const place = { id: 'p', name: 'Library', label: 'Library', lat: 0, lon: 0.02 };
    const trip = tripPreviewFor({
      id: 't',
      plan: only,
      destination: place,
      index,
      alertTypes: ['alpr'],
      units: 'metric',
      now: NOW,
    });
    expect(trip.choices).toHaveLength(1);
  });
});

describe('places list', () => {
  const place = (id: string) => ({ id, name: `Name ${id}`, label: `Label ${id}`, lat: 1, lon: 2 });

  it('lists Home, Work and recents, and finds the place behind each row', () => {
    const { list, byId } = placesList({
      home: place('h'),
      work: place('w'),
      recents: [place('r0'), place('r1')],
    });
    expect(list.sections.map((s) => s.header)).toEqual(['Saved', 'Recent']);
    expect(list.sections[0]!.items.map((i) => i.id)).toEqual(['home', 'work']);
    expect(list.sections[1]!.items[1]).toMatchObject({ id: 'recent:1', title: 'Name r1' });
    expect(byId.get('home')?.id).toBe('h');
    expect(byId.get('recent:1')?.id).toBe('r1');
  });

  it('is empty with a note when nothing is saved, and caps recents', () => {
    expect(placesList({ recents: [] }).list.sections).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => place(`r${i}`));
    expect(placesList({ recents: many }).list.sections[0]!.items).toHaveLength(MAX_LIST_RECENTS);
  });
});

describe('camera alert', () => {
  it('uses the phone’s spoken wording, with the camera name as the short form', () => {
    const alert = cameraAlertFor({ camera: camera('cam-1', 0), distanceMeters: 150 }, 'imperial');
    expect(alert).toMatchObject({
      id: 'cam-1',
      titleVariants: ['License plate camera ahead, 500 ft', 'License plate camera'],
      actionTitle: 'Dismiss',
      durationSeconds: CAMERA_ALERT_SECONDS,
    });
    expect(CAMERA_ALERT_SECONDS).toBeGreaterThanOrEqual(5);
    const speed = cameraAlertFor(
      { camera: camera('s', 0, 'speed'), distanceMeters: 300 },
      'metric',
    );
    expect(speed.titleVariants[0]).toBe('Speed camera ahead, 300 m');
  });
});

describe('map moves', () => {
  const viewport: MapViewport = { center: [-100, 40], bounds: [-101, 39.5, -99, 40.5] };
  const size = { width: 800, height: 400 };

  it('steps a share of the view in the pressed direction', () => {
    const [lon, lat] = pannedCenter(viewport, { kind: 'step', dx: 1, dy: 0 }, size);
    expect(lon).toBeCloseTo(-100 + 2 * PAN_STEP_FRACTION);
    expect(lat).toBe(40);
    const up = pannedCenter(viewport, { kind: 'step', dx: 0, dy: -1 }, size);
    expect(up[1]).toBeCloseTo(40 + PAN_STEP_FRACTION);
  });

  it('follows a finger drag: the map moves with it, so the center moves against it', () => {
    const [lon, lat] = pannedCenter(viewport, { kind: 'drag', dx: 400, dy: 100 }, size);
    expect(lon).toBeCloseTo(-101);
    expect(lat).toBeCloseTo(40.25);
  });

  it('stays on the map', () => {
    const edge: MapViewport = { center: [179.5, 84.9], bounds: [178.5, 84, 180.5, 85.8] };
    const [lon, lat] = pannedCenter(edge, { kind: 'step', dx: 1, dy: -1 }, size);
    expect(lon).toBeLessThan(-179);
    expect(lat).toBeLessThanOrEqual(85);
    expect(pannedCenter(viewport, { kind: 'drag', dx: 5, dy: 5 }, { width: 0, height: 0 })).toEqual(
      viewport.center,
    );
  });
});

describe('CarPlay UI store', () => {
  it('clamps zoom, stops following on a pan and recenters', () => {
    const ui = useCarPlayUi.getState();
    for (let i = 0; i < 10; i++) ui.zoomBy(1);
    expect(useCarPlayUi.getState().zoomOffset).toBe(MAX_ZOOM_OFFSET);
    for (let i = 0; i < 20; i++) ui.zoomBy(-1);
    expect(useCarPlayUi.getState().zoomOffset).toBe(MIN_ZOOM_OFFSET);

    ui.pan('step', 1, 0);
    ui.pan('step', 1, 0);
    expect(useCarPlayUi.getState()).toMatchObject({ following: false, move: { seq: 2, dx: 1 } });
    ui.recenter();
    expect(useCarPlayUi.getState()).toMatchObject({ following: true, zoomOffset: 0 });
  });
});
