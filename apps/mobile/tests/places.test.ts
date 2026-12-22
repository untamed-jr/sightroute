import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Place } from '@sightroute/core';
import { MAX_RECENTS, PLACES_STORAGE_KEY, usePlaces } from '../src/state/places';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

function place(n: number): Place {
  return {
    id: `p${n}`,
    name: `Place ${n}`,
    label: `Place ${n}, Town`,
    lat: 40 + n / 100,
    lon: -105,
  };
}

describe('places store', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    usePlaces.getState().clearAll();
  });

  it('addRecent puts the newest first and dedupes by id', () => {
    const { addRecent } = usePlaces.getState();
    addRecent(place(1));
    addRecent(place(2));
    addRecent({ ...place(1), label: 'Updated label' });
    const recents = usePlaces.getState().recents;
    expect(recents.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(recents[0]?.label).toBe('Updated label');
  });

  it('keeps all of a business search result', () => {
    const overture: Place = {
      ...place(2),
      id: 'overture:x',
      category: 'restaurant',
      address: '1 Main St',
      source: 'overture',
    };
    const { addRecent, setHome } = usePlaces.getState();
    addRecent(overture);
    setHome(overture);
    expect(usePlaces.getState().recents).toEqual([overture]);
    expect(usePlaces.getState().home).toEqual(overture);
  });

  it('still loads places stored by earlier builds, whatever provider found them', async () => {
    // Builds up to 7 kept some results under an id of their own, with only name, label and point.
    const reduced = {
      id: 'saved:40.01000,-105.00000',
      name: 'Place 1',
      label: 'Place 1, Town',
      lat: 40.01,
      lon: -105,
    };
    // A source this build doesn't know.
    const unknown = { ...place(3), id: 'retired:9', category: 'shop', source: 'retired' };
    await AsyncStorage.setItem(
      PLACES_STORAGE_KEY,
      JSON.stringify({
        state: { recents: [reduced, unknown, place(4)], home: reduced, work: unknown },
        version: 1,
      }),
    );
    await usePlaces.persist.rehydrate();
    const state = usePlaces.getState();
    expect(state.recents).toEqual([reduced, unknown, place(4)]);
    expect(state.home).toEqual(reduced);
    expect(state.work).toEqual(unknown);
  });

  it('addRecent caps recents at 20', () => {
    const { addRecent } = usePlaces.getState();
    for (let i = 1; i <= 25; i++) addRecent(place(i));
    const recents = usePlaces.getState().recents;
    expect(MAX_RECENTS).toBe(20);
    expect(recents).toHaveLength(20);
    expect(recents[0]?.id).toBe('p25');
    expect(recents[19]?.id).toBe('p6');
  });

  it('sets Home and Work, persists, and clearAll removes everything', async () => {
    const { addRecent, setHome, setWork, clearAll } = usePlaces.getState();
    addRecent(place(1));
    setHome(place(2));
    setWork(place(3));
    const raw = await AsyncStorage.getItem(PLACES_STORAGE_KEY);
    expect(JSON.parse(raw ?? '{}').state).toMatchObject({
      recents: [place(1)],
      home: place(2),
      work: place(3),
    });

    clearAll();
    const state = usePlaces.getState();
    expect(state.recents).toEqual([]);
    expect(state.home).toBeUndefined();
    expect(state.work).toBeUndefined();
  });
});
