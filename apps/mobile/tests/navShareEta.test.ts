import { describe, expect, it, jest } from '@jest/globals';
import { Share } from 'react-native';

import { destinationText, etaShareMessage, shareEta } from '../src/nav/shareEta';
import { formatArrivalTime } from '../src/nav/TripBar';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const NOW = new Date(2026, 0, 5, 17, 20, 0).getTime();
const cafe = {
  name: 'Blue Bottle Coffee',
  label: '66 Mint St, San Francisco',
  lat: 37.78,
  lon: -122.4,
};

describe('share arrival time', () => {
  it('names the destination and the arrival time, with no link or coordinates', () => {
    const message = etaShareMessage(cafe, NOW, 20 * 60);
    expect(message).toBe(
      `I'm on my way to Blue Bottle Coffee, arriving around ${formatArrivalTime(NOW, 1200)} (Sightroute)`,
    );
    expect(message).not.toMatch(/http|37\.78|-122/);
  });

  it('falls back to the label, and to coordinates only when there is no name at all', () => {
    expect(destinationText({ ...cafe, name: ' ' })).toBe('66 Mint St, San Francisco');
    expect(destinationText({ ...cafe, name: '', label: '' })).toBe('37.7800, -122.4000');
  });

  it('opens the system share sheet with the message', () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    shareEta(cafe, 600, NOW);
    expect(share).toHaveBeenCalledWith({ message: etaShareMessage(cafe, NOW, 600) });
    share.mockRestore();
  });
});
