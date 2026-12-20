import { describe, expect, it } from '@jest/globals';
import { CameraIndex, type Camera, type PlannedRoutes, type ScoredRoute } from '@sightroute/core';

import { routingStrings } from '../src/i18n/routing';
import { compareRoutes, privacyForPick } from '../src/routing/compare';

const c = routingStrings.compare;

/** A straight route along a meridian from `lon`, `minutes` long. */
function route(id: string, lon: number, minutes: number): ScoredRoute {
  return {
    id,
    shape: [
      { lat: 0, lon },
      { lat: 0.1, lon },
    ],
    distanceMeters: 11000,
    durationSeconds: minutes * 60,
    maneuvers: [],
    summary: '',
    hits: [],
    cameraCount: 0,
  };
}

function cam(id: string, lon: number, lat: number, type: Camera['type']): Camera {
  return { id, lat, lon, type, directions: [] };
}

// The fastest route (lon 0) passes 2 plate readers and a speed camera; the Privacy route
// (lon 1) passes no plate reader but 2 red-light cameras.
const INDEX = new CameraIndex([
  cam('a1', 0, 0.02, 'alpr'),
  cam('a2', 0, 0.04, 'alpr'),
  cam('s1', 0, 0.06, 'speed'),
  cam('r1', 1, 0.02, 'red_light'),
  cam('r2', 1, 0.05, 'red_light'),
]);

const PRIVACY_PLAN: PlannedRoutes = {
  routes: [route('fast', 0, 23), route('private', 1, 27), route('other', 2, 30)],
  recommendedId: 'private',
  mode: 'privacy',
  avoidedCount: 2,
  unavoidableCount: 0,
  baselineCameraCount: 2,
};

const FASTEST_PLAN: PlannedRoutes = {
  ...PRIVACY_PLAN,
  routes: [route('fast', 0, 23), route('other', 2, 30)],
  recommendedId: 'fast',
  mode: 'fastest',
  avoidedCount: 0,
};

const ALL = ['alpr', 'speed', 'red_light'] as const;

describe('compareRoutes', () => {
  it('reads both routes from a Privacy plan, counting every alert type on each', () => {
    const cmp = compareRoutes(PRIVACY_PLAN, INDEX, ALL);
    expect(cmp.fastest.route.id).toBe('fast');
    expect(cmp.fastest.cameras).toMatchObject({
      count: 3,
      byType: { alpr: 2, speed: 1, red_light: 0 },
    });
    expect(cmp.privacy?.route.id).toBe('private');
    // Fewer plate readers is not "no cameras": the red-light cameras count too.
    expect(cmp.privacy?.cameras).toMatchObject({
      count: 2,
      byType: { alpr: 0, speed: 0, red_light: 2 },
    });
    expect(cmp.privacy?.extraMinutes).toBe(4);
    expect(cmp.fastest.extraMinutes).toBe(0);
    expect(cmp.samePrivacy).toBe(false);
  });

  it('counts only the types that alert', () => {
    const cmp = compareRoutes(PRIVACY_PLAN, INDEX, ['alpr']);
    expect(cmp.fastest.cameras?.count).toBe(2);
    expect(cmp.privacy?.cameras?.count).toBe(0);
  });

  it('has no Privacy option for a fastest plan', () => {
    const cmp = compareRoutes(FASTEST_PLAN, INDEX, ALL);
    expect(cmp.fastest.route.id).toBe('fast');
    expect(cmp.privacy).toBeUndefined();
    expect(cmp.samePrivacy).toBe(false);
  });

  it('shows one option when the fastest route is already the Privacy route', () => {
    const plan: PlannedRoutes = { ...PRIVACY_PLAN, recommendedId: 'fast' };
    const cmp = compareRoutes(plan, INDEX, ALL);
    expect(cmp.privacy).toBeUndefined();
    expect(cmp.samePrivacy).toBe(true);
  });

  it('makes no camera claims without camera data', () => {
    const cmp = compareRoutes(PRIVACY_PLAN, null, ALL);
    expect(cmp.fastest.cameras).toBeNull();
    expect(cmp.privacy?.cameras).toBeNull();
  });

  it('writes the options as the preview shows them', () => {
    const cmp = compareRoutes(PRIVACY_PLAN, INDEX, ALL);
    expect(c.option(c.fastest, '23 min', 3, 0, false)).toBe('Fastest · 23 min · 3 cameras');
    expect(c.option(c.privacy, '27 min', 2, cmp.privacy!.extraMinutes, true)).toBe(
      'Privacy · 27 min · 2 cameras (+4 min)',
    );
    expect(c.option(c.privacy, '23 min', 1, 0, true)).toBe(
      'Privacy · 23 min · 1 camera (no extra time)',
    );
    expect(c.option(c.fastest, '23 min', 0, 0, false)).toBe('Fastest · 23 min · no cameras');
    expect(c.byType({ alpr: 2, speed: 1, red_light: 0 })).toBe('2 plate readers, 1 speed camera');
  });
});

describe('privacyForPick', () => {
  it('keeps rerouting around cameras for the Privacy pick and the other alternates', () => {
    expect(privacyForPick(PRIVACY_PLAN, 'private', true)).toBe(true);
    expect(privacyForPick(PRIVACY_PLAN, 'other', true)).toBe(true);
  });

  it('reroutes for speed once the driver explicitly picks the fastest route', () => {
    expect(privacyForPick(PRIVACY_PLAN, 'fast', true)).toBe(false);
  });

  it('keeps Privacy rerouting when the fastest route is the Privacy pick, with the switch on', () => {
    expect(privacyForPick({ ...PRIVACY_PLAN, recommendedId: 'fast' }, 'fast', true)).toBe(true);
  });

  it('with the switch off, goes Privacy only for a Privacy pick that differs from the fastest', () => {
    expect(privacyForPick({ ...PRIVACY_PLAN, recommendedId: 'fast' }, 'fast', false)).toBe(false);
    expect(privacyForPick(PRIVACY_PLAN, 'private', false)).toBe(true);
    expect(privacyForPick(PRIVACY_PLAN, 'fast', false)).toBe(false);
  });

  it('never turns a fastest plan into a Privacy one', () => {
    expect(privacyForPick(FASTEST_PLAN, 'fast', true)).toBe(false);
    expect(privacyForPick(FASTEST_PLAN, 'fast', false)).toBe(false);
  });
});
