import { beforeEach, describe, expect, it } from '@jest/globals';
import { MAX_TRIP_STOPS, type Place, type PlannedRoutes } from '@sightroute/core';

import { stopsKey, useTrip } from '../src/state/trip';

/** A place; each id gets its own spot unless one is given. */
const place = (id: string, lat = 37 + id.charCodeAt(0) / 1000, lon = -122.4): Place => ({
  id,
  name: `Place ${id}`,
  label: `Place ${id}, San Francisco`,
  lat,
  lon,
});

const plan = { routes: [], recommendedId: 'r' } as unknown as PlannedRoutes;

beforeEach(() => {
  useTrip.getState().clear();
});

describe('trip stops', () => {
  it('starts with no stops, and a new destination drops any', () => {
    expect(useTrip.getState().stops).toEqual([]);
    useTrip.getState().setDestination(place('d'));
    useTrip.getState().addStop(place('a'));
    useTrip.getState().setDestination(place('e'));
    expect(useTrip.getState().stops).toEqual([]);
  });

  it(`adds stops in order, up to ${MAX_TRIP_STOPS}`, () => {
    const trip = useTrip.getState();
    trip.setDestination(place('d'));
    expect(trip.addStop(place('a'))).toBe(true);
    expect(trip.addStop(place('b', 37.71))).toBe(true);
    expect(trip.addStop(place('c', 37.72))).toBe(true);
    expect(trip.addStop(place('x', 37.73))).toBe(false);
    expect(useTrip.getState().stops.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('refuses a stop that is already on the trip', () => {
    const trip = useTrip.getState();
    trip.setDestination(place('d'));
    trip.addStop(place('a'));
    expect(trip.addStop(place('a'))).toBe(false);
    expect(trip.addStop(place('d'))).toBe(false);
    expect(useTrip.getState().stops).toHaveLength(1);
  });

  it('removes and reorders stops', () => {
    const trip = useTrip.getState();
    trip.setDestination(place('d'));
    trip.addStop(place('a'));
    trip.addStop(place('b', 37.71));
    trip.addStop(place('c', 37.72));
    trip.moveStop(2, -1);
    expect(useTrip.getState().stops.map((s) => s.id)).toEqual(['a', 'c', 'b']);
    trip.moveStop(0, -1); // already first: nothing moves
    trip.moveStop(2, 1); // already last
    expect(useTrip.getState().stops.map((s) => s.id)).toEqual(['a', 'c', 'b']);
    trip.removeStop(1);
    expect(useTrip.getState().stops.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('drops the plan when the stops change, because it no longer fits the trip', () => {
    const trip = useTrip.getState();
    trip.setDestination(place('d'));
    trip.setPlanned(plan, true);
    trip.addStop(place('a'));
    expect(useTrip.getState().planned).toBeUndefined();
    trip.setPlanned(plan, true);
    trip.moveStop(0, 1);
    expect(useTrip.getState().planned).toBe(plan); // nothing moved, plan kept
    trip.removeStop(0);
    expect(useTrip.getState().planned).toBeUndefined();
  });

  it('reaching a stop drops it and keeps the plan being driven', () => {
    const trip = useTrip.getState();
    trip.setDestination(place('d'));
    trip.addStop(place('a'));
    trip.addStop(place('b', 37.71));
    trip.setPlanned(plan, true);
    trip.reachStop();
    expect(useTrip.getState().stops.map((s) => s.id)).toEqual(['b']);
    expect(useTrip.getState().planned).toBe(plan);
  });

  it('clear forgets the stops', () => {
    useTrip.getState().addStop(place('a'));
    useTrip.getState().clear();
    expect(useTrip.getState().stops).toEqual([]);
  });

  it('keys stops by place and position, for plan caches', () => {
    expect(stopsKey([])).toBe('');
    expect(stopsKey([place('a', 1, 2), place('b', 3, 4)])).toBe('a@1,2;b@3,4');
  });
});
