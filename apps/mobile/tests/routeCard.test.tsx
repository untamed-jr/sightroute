import { describe, expect, it, jest } from '@jest/globals';
import type { PlannedRoutes, ScoredRoute } from '@sightroute/core';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { formatClock, RouteCard } from '../src/components/RouteCard';
import { routingStrings } from '../src/i18n/routing';
import type { RouteCameraSummary } from '../src/routing/cameraSummary';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

function scored(id: string, durationSeconds: number, cameraCount: number): ScoredRoute {
  return {
    id,
    shape: [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 0.1 },
    ],
    distanceMeters: 13_196, // 8.2 mi, 13 km
    durationSeconds,
    maneuvers: [],
    summary: '',
    hits: [],
    cameraCount,
  };
}

const FASTEST = scored('fast', 24 * 60, 9);
const PRIVATE = scored('private', 29 * 60, 2);

const PRIVACY_PLAN: PlannedRoutes = {
  routes: [FASTEST, PRIVATE],
  recommendedId: 'private',
  mode: 'privacy',
  avoidedCount: 7,
  unavoidableCount: 2,
  baselineCameraCount: 9,
};

const SIX: RouteCameraSummary = { count: 6, types: ['alpr', 'speed'], hits: [] };
const NOW = new Date(2026, 11, 18, 17, 0, 0);

describe('RouteCard', () => {
  it('renders the avoided and unavoidable copy on the Privacy route', async () => {
    await render(
      <RouteCard
        route={PRIVATE}
        plan={PRIVACY_PLAN}
        cameras={SIX}
        units="imperial"
        selected
        now={NOW}
      />,
    );
    expect(screen.getByText('29 min')).toBeOnTheScreen();
    expect(screen.getByText('6 cameras')).toBeOnTheScreen();
    expect(screen.getByText('Avoids 7 of 9 cameras · +5 min')).toBeOnTheScreen();
    expect(screen.getByText('2 cameras can’t be avoided on this trip')).toBeOnTheScreen();
    expect(screen.getByText('Privacy route')).toBeOnTheScreen();
    const arrive = formatClock(new Date(NOW.getTime() + 29 * 60 * 1000));
    expect(screen.getByText(`8.2 mi · Arrive ${arrive}`)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { checked: true })).toBeOnTheScreen();
  });

  it('notes the Route options the plan avoided, for VoiceOver too', async () => {
    await render(
      <RouteCard
        route={FASTEST}
        plan={PRIVACY_PLAN}
        cameras={SIX}
        units="imperial"
        roadAvoids={['tolls', 'highways', 'ferries']}
        selected={false}
        now={NOW}
      />,
    );
    const note = 'Avoiding tolls, highways and ferries';
    expect(screen.getByText(note)).toBeOnTheScreen();
    expect(screen.getByRole('radio').props.accessibilityLabel).toContain(note);
  });

  it('words one or two avoided road features', () => {
    expect(routingStrings.route.avoiding(['tolls'])).toBe('Avoiding tolls');
    expect(routingStrings.route.avoiding(['highways', 'ferries'])).toBe(
      'Avoiding highways and ferries',
    );
  });

  it('notes no Route options when none are on', async () => {
    await render(
      <RouteCard route={FASTEST} plan={PRIVACY_PLAN} cameras={SIX} units="imperial" selected />,
    );
    expect(screen.queryByText(/^Avoiding/)).toBeNull();
  });

  it('says a single camera can’t be avoided', async () => {
    await render(
      <RouteCard
        route={PRIVATE}
        plan={{ ...PRIVACY_PLAN, unavoidableCount: 1, avoidedCount: 8 }}
        cameras={{ count: 1, types: ['alpr'], hits: [] }}
        units="metric"
        selected={false}
        now={NOW}
      />,
    );
    expect(screen.getByText('1 camera')).toBeOnTheScreen();
    expect(screen.getByText('1 camera can’t be avoided on this trip')).toBeOnTheScreen();
    expect(screen.getByText(/^13 km/)).toBeOnTheScreen();
  });

  it('shows no avoidance copy on the fastest route or with Privacy route off', async () => {
    await render(
      <RouteCard
        route={FASTEST}
        plan={PRIVACY_PLAN}
        cameras={SIX}
        units="imperial"
        selected={false}
        now={NOW}
      />,
    );
    expect(screen.getByText('Fastest')).toBeOnTheScreen();
    expect(screen.queryByText(/^Avoids/)).toBeNull();
    expect(screen.queryByText(/can’t be avoided/)).toBeNull();

    await render(
      <RouteCard
        route={FASTEST}
        plan={{ ...PRIVACY_PLAN, mode: 'fastest', recommendedId: 'fast', unavoidableCount: 9 }}
        cameras={SIX}
        units="imperial"
        selected
        now={NOW}
      />,
    );
    expect(screen.queryByText(/can’t be avoided/)).toBeNull();
    expect(screen.queryByText('Privacy route')).toBeNull();
  });

  it('says "no extra time" and "No cameras" when that is the case', async () => {
    const free = scored('free', 24 * 60, 0);
    await render(
      <RouteCard
        route={free}
        plan={{
          routes: [free],
          recommendedId: 'free',
          mode: 'privacy',
          avoidedCount: 3,
          unavoidableCount: 0,
          baselineCameraCount: 3,
        }}
        cameras={{ count: 0, types: [], hits: [] }}
        units="imperial"
        selected
        now={NOW}
      />,
    );
    expect(screen.getByText('Avoids 3 of 3 cameras · no extra time')).toBeOnTheScreen();
    expect(screen.getByText('No cameras')).toBeOnTheScreen();
  });

  it('makes no camera claims when the camera data is unavailable', async () => {
    await render(
      <RouteCard
        route={PRIVATE}
        plan={{ ...PRIVACY_PLAN, avoidedCount: 0, unavoidableCount: 0, baselineCameraCount: 0 }}
        cameras={null}
        units="imperial"
        selected
        now={NOW}
      />,
    );
    expect(screen.getByText('Camera data unavailable')).toBeOnTheScreen();
    expect(screen.queryByText('Privacy route')).toBeNull();
    expect(screen.queryByText(/No cameras/)).toBeNull();
  });

  it('selects the route when pressed', async () => {
    const onPress = jest.fn();
    await render(
      <RouteCard
        route={FASTEST}
        plan={PRIVACY_PLAN}
        cameras={SIX}
        units="imperial"
        selected={false}
        onPress={onPress}
        now={NOW}
      />,
    );
    await fireEvent.press(screen.getByRole('radio'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('says when the search for a Privacy route could not finish', async () => {
    const t = routingStrings.route;
    const plan: PlannedRoutes = { ...PRIVACY_PLAN, degraded: true };
    await render(
      <RouteCard route={PRIVATE} plan={plan} cameras={SIX} units="imperial" selected now={NOW} />,
    );
    expect(screen.getByText(t.degradedTitle)).toBeOnTheScreen();
    expect(screen.getByText(t.degradedBody)).toBeOnTheScreen();
    // The planner may overstate what can't be avoided when it stopped early, so no such claim.
    expect(screen.queryByText(/can’t be avoided/)).toBeNull();
    expect(screen.getByRole('radio')).toHaveAccessibleName(new RegExp(t.degradedTitle));
  });

  it.each([
    ['rate_limited', routingStrings.route.degradedBodyRateLimited],
    ['network', routingStrings.route.degradedBodyNetwork],
    ['error', routingStrings.route.degradedBody],
  ] as const)('says why the search stopped when the reason is %s', async (reason, body) => {
    const t = routingStrings.route;
    const plan: PlannedRoutes = { ...PRIVACY_PLAN, degraded: true, degradedReason: reason };
    await render(
      <RouteCard route={PRIVATE} plan={plan} cameras={SIX} units="imperial" selected now={NOW} />,
    );
    expect(screen.getByText(t.degradedTitle)).toBeOnTheScreen();
    expect(screen.getByText(body)).toBeOnTheScreen();
    expect(screen.getByRole('radio').props.accessibilityLabel).toContain(body);
  });

  it('shows the degraded note only on the recommended route', async () => {
    const plan: PlannedRoutes = { ...PRIVACY_PLAN, degraded: true };
    await render(
      <RouteCard
        route={FASTEST}
        plan={plan}
        cameras={SIX}
        units="imperial"
        selected={false}
        now={NOW}
      />,
    );
    expect(screen.queryByText(routingStrings.route.degradedTitle)).toBeNull();
  });
});
