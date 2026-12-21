import { describe, expect, it, jest } from '@jest/globals';
import type { Fix, RouteProgress } from '@sightroute/core';
import { render, screen } from '@testing-library/react-native';

import { StyleSheet } from 'react-native';

import { drivingStrings } from '../src/i18n/driving';
import { SpeedLimitSign } from '../src/nav/SpeedLimitSign';
import { liveSpeedLimitWanted, NO_SPEED_READOUT, speedReadout } from '../src/nav/speedReadout';
import { useSettings } from '../src/state/settings';
import { contrast } from './colorHelpers';
import { eastRoute } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const MPH = 0.44704;
const route = {
  ...eastRoute(),
  speedLimits: [{ beginShapeIndex: 0, endShapeIndex: 1, value: 35, unit: 'mph' as const }],
};
const progress = { shapeIndex: 0 } as RouteProgress;
const fix = (mph: number): Fix => ({ lat: 0, lon: 0, accuracy: 5, speed: mph * MPH, timestamp: 0 });
const nav = (speedMph: number, extra: object = {}) => ({
  mode: 'route' as const,
  route,
  progress,
  fix: fix(speedMph),
  offRoute: false,
  rerouting: false,
  weakSignal: false,
  status: 'active' as const,
  ...extra,
});
const LIVE = { value: 45, unit: 'mph' as const };
const settings = {
  units: 'imperial' as const,
  showSpeedLimit: true,
  speedingThreshold: 5 as const,
};

describe('speedReadout', () => {
  it('shows the limit where the driver is and their speed, in mph', () => {
    expect(speedReadout(nav(30), settings)).toEqual({
      limit: 35,
      speed: 30,
      over: false,
      source: 'route',
    });
  });

  it('is over only by the threshold, comparing the displayed numbers', () => {
    expect(speedReadout(nav(39), settings).over).toBe(false);
    expect(speedReadout(nav(40), settings).over).toBe(true);
    expect(speedReadout(nav(36), { ...settings, speedingThreshold: 0 }).over).toBe(true);
  });

  it('converts for metric users', () => {
    expect(speedReadout(nav(31.07), { ...settings, units: 'metric' })).toMatchObject({
      limit: 56,
      speed: 50,
    });
  });

  it('hides the limit off the route or where it is unknown, never guessing', () => {
    expect(speedReadout(nav(30, { offRoute: true }), settings)).toEqual({
      limit: null,
      speed: 30,
      over: false,
    });
    expect(speedReadout(nav(30, { route: eastRoute() }), settings).limit).toBeNull();
    expect(speedReadout(nav(30, { progress: undefined }), settings).limit).toBeNull();
  });

  it('shows the speed only when GPS reports a valid one', () => {
    expect(speedReadout(nav(30, { fix: { ...fix(0), speed: -1 } }), settings)).toEqual({
      limit: 35,
      speed: null,
      over: false,
      source: 'route',
    });
    expect(speedReadout(nav(30, { weakSignal: true }), settings).speed).toBeNull();
  });

  it('shows nothing with the sign turned off', () => {
    expect(speedReadout(nav(30), { ...settings, showSpeedLimit: false })).toBe(NO_SPEED_READOUT);
    expect(
      speedReadout(nav(30, { mode: 'drive' }), { ...settings, showSpeedLimit: false }, LIVE),
    ).toBe(NO_SPEED_READOUT);
  });

  it('in Drive mode shows the live limit for the road, or just the speed without one', () => {
    expect(speedReadout(nav(30, { mode: 'drive', route: undefined }), settings, LIVE)).toEqual({
      limit: 45,
      speed: 30,
      over: false,
      source: 'live',
    });
    expect(speedReadout(nav(51, { mode: 'drive' }), settings, LIVE).over).toBe(true);
    expect(speedReadout(nav(30, { mode: 'drive' }), settings, null)).toEqual({
      limit: null,
      speed: 30,
      over: false,
    });
  });

  it('marks where the limit came from: the route, a pack or the live lookup', () => {
    const drive = nav(30, { mode: 'drive' });
    expect(speedReadout(drive, settings, { ...LIVE, source: 'pack' }).source).toBe('pack');
    expect(speedReadout(drive, settings, { ...LIVE, source: 'live' }).source).toBe('live');
    expect(speedReadout(nav(30), settings, { ...LIVE, source: 'pack' }).source).toBe('route');
    expect(speedReadout(drive, settings, null).source).toBeUndefined();
  });

  it('off route or rerouting, shows the live limit until the new route is followed', () => {
    expect(speedReadout(nav(30, { offRoute: true }), settings, LIVE).limit).toBe(45);
    expect(speedReadout(nav(30, { rerouting: true }), settings, LIVE).limit).toBe(45);
    // On the route, the route's own limit wins.
    expect(speedReadout(nav(30), settings, LIVE).limit).toBe(35);
  });

  it('knows when a live limit is wanted', () => {
    const on = { ...settings };
    expect(liveSpeedLimitWanted(nav(30, { mode: 'drive', status: 'active' }), on)).toBe(true);
    expect(liveSpeedLimitWanted(nav(30, { status: 'active', offRoute: true }), on)).toBe(true);
    expect(liveSpeedLimitWanted(nav(30, { status: 'active', rerouting: true }), on)).toBe(true);
    expect(liveSpeedLimitWanted(nav(30, { status: 'active' }), on)).toBe(false);
    expect(liveSpeedLimitWanted(nav(30, { mode: 'drive', status: 'ended' }), on)).toBe(false);
    expect(
      liveSpeedLimitWanted(nav(30, { mode: 'drive', status: 'active' }), {
        ...on,
        showSpeedLimit: false,
      }),
    ).toBe(false);
  });
});

describe('SpeedLimitSign', () => {
  it('draws the sign and the speed, with one summary label', async () => {
    await render(
      <SpeedLimitSign readout={{ limit: 35, speed: 30, over: false }} units="imperial" />,
    );
    expect(screen.getByTestId('speed-limit-sign')).toBeOnTheScreen();
    expect(screen.getByTestId('current-speed')).toBeOnTheScreen();
    expect(screen.getByLabelText('Speed limit 35 mph. Your speed 30 mph.')).toBeOnTheScreen();
  });

  it('says "over the limit", not just red, when over', async () => {
    await render(
      <SpeedLimitSign readout={{ limit: 35, speed: 41, over: true }} units="imperial" />,
    );
    expect(screen.getByTestId('current-speed-over')).toBeOnTheScreen();
    expect(
      screen.getByLabelText(drivingStrings.speed.label(35, 41, 'mph', true)),
    ).toBeOnTheScreen();
    expect(drivingStrings.speed.label(35, 41, 'mph', true)).toContain('over the limit');
  });

  it.each(['light', 'dark'] as const)(
    '%s: the speed and its unit are readable on the red when over (4.5:1)',
    async (scheme) => {
      useSettings.setState({ theme: scheme });
      await render(
        <SpeedLimitSign readout={{ limit: 35, speed: 41, over: true }} units="imperial" />,
      );
      const box = StyleSheet.flatten(screen.getByTestId('current-speed-over').props.style);
      for (const text of [screen.getByText('41'), screen.getByText('mph')]) {
        const color = StyleSheet.flatten(text.props.style).color as string;
        expect(contrast(color, box.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('hides the sign when the limit is unknown, and draws nothing with no numbers', async () => {
    await render(
      <SpeedLimitSign readout={{ limit: null, speed: 30, over: false }} units="metric" />,
    );
    expect(screen.queryByTestId('speed-limit-sign')).toBeNull();
    expect(screen.getByText('km/h')).toBeOnTheScreen();
    await render(<SpeedLimitSign readout={NO_SPEED_READOUT} units="metric" />);
    expect(screen.queryByTestId('speed-readout')).toBeNull();
  });
});
