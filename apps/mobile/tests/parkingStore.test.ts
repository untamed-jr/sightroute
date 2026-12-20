import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  activeSpot,
  isExpired,
  PARKING_STORAGE_KEY,
  PARKING_TTL_MS,
  sanitizeParking,
  spotToPlace,
  useParking,
} from '../src/state/parking';
import { sanitizeReports, useReports } from '../src/state/reports';
import { timeAgo } from '../src/i18n/report';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const T0 = 1_800_000_000_000;

describe('parking store', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useParking.getState().clear();
    useReports.getState().clearAll();
  });

  it('keeps only one spot, with a trimmed note, and persists it on the device', async () => {
    const { save } = useParking.getState();
    save({ lat: 1, lon: 2, note: 'old' }, T0);
    save({ lat: 3, lon: 4, note: '  Level 3,\n row B ' }, T0 + 1);
    expect(useParking.getState().spot).toEqual({
      lat: 3,
      lon: 4,
      savedAt: T0 + 1,
      note: 'Level 3, row B',
    });
    const raw = await AsyncStorage.getItem(PARKING_STORAGE_KEY);
    expect(JSON.parse(raw ?? '{}').state.spot.lat).toBe(3);
  });

  it('expires after 7 days and prune clears it', () => {
    useParking.getState().save({ lat: 1, lon: 2 }, T0);
    const spot = useParking.getState().spot!;
    expect(isExpired(spot, T0 + PARKING_TTL_MS - 1)).toBe(false);
    expect(isExpired(spot, T0 + PARKING_TTL_MS)).toBe(true);
    expect(activeSpot(spot, T0 + PARKING_TTL_MS)).toBeUndefined();
    useParking.getState().prune(T0 + PARKING_TTL_MS - 1);
    expect(useParking.getState().spot).toBeDefined();
    useParking.getState().prune(T0 + PARKING_TTL_MS);
    expect(useParking.getState().spot).toBeUndefined();
  });

  it('drops expired or malformed stored spots when loading', () => {
    const fresh = { lat: 1, lon: 2, savedAt: T0 };
    expect(sanitizeParking({ spot: fresh }, T0 + 1000).spot).toMatchObject(fresh);
    expect(sanitizeParking({ spot: fresh }, T0 + PARKING_TTL_MS)).toEqual({});
    expect(sanitizeParking({ spot: { lat: 'x' } }, T0)).toEqual({});
    expect(sanitizeParking(null, T0)).toEqual({});
  });

  it('removes an expired spot from the device when the app loads', async () => {
    const old = { lat: 1, lon: 2, savedAt: Date.now() - PARKING_TTL_MS - 60_000 };
    await AsyncStorage.setItem(
      PARKING_STORAGE_KEY,
      JSON.stringify({ state: { spot: old }, version: 1 }),
    );
    await useParking.persist.rehydrate();
    expect(useParking.getState().spot).toBeUndefined();
    const raw = await AsyncStorage.getItem(PARKING_STORAGE_KEY);
    expect(JSON.parse(raw ?? '{}').state?.spot).toBeUndefined();
  });

  it('turns a spot into a destination for the route preview', () => {
    const place = spotToPlace({ lat: 5, lon: 6, savedAt: T0, note: 'Row B' });
    expect(place).toMatchObject({ lat: 5, lon: 6, name: 'My parked car' });
    expect(place.label).toContain('Row B');
  });

  it('formats how long ago it was saved', () => {
    expect(timeAgo(T0, T0 + 10_000)).toBe('just now');
    expect(timeAgo(T0, T0 + 35 * 60_000)).toBe('35 minutes ago');
    expect(timeAgo(T0, T0 + 3 * 3_600_000)).toBe('3 hours ago');
    expect(timeAgo(T0, T0 + 2 * 86_400_000)).toBe('2 days ago');
  });
});

describe('reports store', () => {
  beforeEach(() => useReports.getState().clearAll());
  it('remembers the explainer and only recent send times', () => {
    const { markExplainerSeen, recordSend } = useReports.getState();
    markExplainerSeen();
    recordSend(T0);
    recordSend(T0 + 3_700_000);
    expect(useReports.getState().explainerSeen).toBe(true);
    expect(useReports.getState().sentAt).toEqual([T0 + 3_700_000]);
  });
  it('sanitizes stored data', () => {
    expect(sanitizeReports({ explainerSeen: true, sentAt: [T0, 'x', T0 - 4_000_000] }, T0)).toEqual(
      {
        explainerSeen: true,
        sentAt: [T0],
      },
    );
  });
});
