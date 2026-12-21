import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Location from 'expo-location';
import Onboarding from '../src/app/onboarding';
import { strings } from '../src/i18n';
import { useSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  requestBackgroundPermissionsAsync: jest.fn(),
}));

const requestForeground = jest.mocked(Location.requestForegroundPermissionsAsync);
const o = strings.onboarding;

async function goToLocationStep() {
  await render(<Onboarding />);
  for (const card of o.cards) {
    expect(screen.getByText(card.title)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: o.next }));
  }
  expect(screen.getByText(o.location.title)).toBeTruthy();
}

describe('onboarding', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
    requestForeground.mockReset();
  });

  it('shows the three cards with the spec copy', () => {
    expect(o.cards.map((c) => c.title)).toEqual([
      'See the cameras on your drive.',
      'Route around them, or just get warned.',
      'Free. No account. Your saved places stay on your phone.',
    ]);
  });

  it('completes and sets onboarded when location is granted', async () => {
    requestForeground.mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
    await goToLocationStep();
    expect(useSettings.getState().onboarded).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: o.location.continue }));

    expect(requestForeground).toHaveBeenCalledTimes(1);
    expect(Location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
    expect(useSettings.getState().onboarded).toBe(true);
  });

  it('shows a gentle note when location is denied, then still completes', async () => {
    requestForeground.mockResolvedValue({ granted: false } as Location.LocationPermissionResponse);
    await goToLocationStep();

    await fireEvent.press(screen.getByRole('button', { name: o.location.continue }));

    expect(await screen.findByText(o.location.deniedBody)).toBeTruthy();
    expect(useSettings.getState().onboarded).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: o.location.done }));
    expect(useSettings.getState().onboarded).toBe(true);
  });

  it('still lets the user finish if the permission request throws', async () => {
    requestForeground.mockRejectedValue(new Error('unavailable'));
    await render(<Onboarding />);
    await fireEvent.press(screen.getByRole('button', { name: o.skip }));
    await fireEvent.press(screen.getByRole('button', { name: o.location.continue }));
    await fireEvent.press(await screen.findByRole('button', { name: o.location.done }));
    expect(useSettings.getState().onboarded).toBe(true);
  });
});
