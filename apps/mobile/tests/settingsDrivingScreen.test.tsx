import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { DrivingSettings } from '../src/components/DrivingSettings';
import { drivingStrings } from '../src/i18n/driving';
import { useSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const t = drivingStrings.settings;

describe('Settings → Driving', () => {
  beforeEach(() => useSettings.getState().resetAll());

  it('picks a vehicle marker, as a radio group with the dot selected first', async () => {
    await render(<DrivingSettings />);
    expect(screen.getByRole('radio', { name: t.puckNames.dot })).toBeSelected();
    await fireEvent.press(screen.getByRole('radio', { name: t.puckNames.pickup }));
    expect(useSettings.getState().puckStyle).toBe('pickup');
    expect(screen.getByRole('radio', { name: t.puckNames.pickup })).toBeSelected();
  });

  it('sets the warning threshold in the user units and the chime', async () => {
    await render(<DrivingSettings />);
    await fireEvent.press(screen.getByRole('radio', { name: `${t.warnOver}: 10 mph` }));
    expect(useSettings.getState().speedingThreshold).toBe(10);
    await fireEvent.press(screen.getByRole('switch', { name: t.chime }));
    expect(useSettings.getState().speedingChime).toBe(true);
  });

  it('offers km/h equivalents for metric', async () => {
    useSettings.getState().set({ units: 'metric' });
    await render(<DrivingSettings />);
    await fireEvent.press(screen.getByRole('radio', { name: `${t.warnOver}: 16 km/h` }));
    expect(useSettings.getState().speedingThreshold).toBe(10);
  });

  it('hides the warning options while the sign is off', async () => {
    await render(<DrivingSettings />);
    await fireEvent.press(screen.getByRole('switch', { name: t.speedLimit }));
    expect(useSettings.getState().showSpeedLimit).toBe(false);
    expect(screen.queryByRole('switch', { name: t.chime })).toBeNull();
  });
});
