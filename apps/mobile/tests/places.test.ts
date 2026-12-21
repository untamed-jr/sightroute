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

  it('keeps only the name, label and point of a TomTom place, and all of an Overture one', () => {
    const tomtom: Place = {
      ...place(1),
      id: 'tomtom:abc',
      category: 'restaurant',
      address: '5 Market St',
      source: 'tomtom',
    };
    const overture: Place = {
      ...place(2),
      id: 'overture:x',
      address: '1 Main St',
      source: 'overture',
    };
    const { addRecent, setHome, setWork } = usePlaces.getState();
    addRecent(tomtom);
    addRecent(overture);
    setHome(tomtom);
    setWork(overture);
    const saved = {
      id: 'saved:40.01000,-105.00000',
      name: 'Place 1',
      label: 'Place 1, Town',
      lat: 40.01,
      lon: -105,
    };
    const state = usePlaces.getState();
    expect(state.recents).toEqual([overture, saved]);
    expect(state.home).toEqual(saved);
    expect(state.work).toEqual(overture);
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
