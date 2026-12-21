import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import OfflineSpeedLimitsScreen from '../src/app/offline-speed-limits';
import { DrivingSettings } from '../src/components/DrivingSettings';
import { drivingStrings } from '../src/i18n/driving';
import type { PackEntry } from '../src/speedLimits/manifest';
import { usePackStore } from '../src/speedLimits/packStore';
import { useSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (p: string) => mockPush(p),
    back: jest.fn(),
    canGoBack: () => true,
    replace: jest.fn(),
  },
}));
const mockManager = {
  refreshManifest: jest.fn(async (_force?: boolean) => null),
  install: jest.fn(async (_id: string, _opts?: { user?: boolean }) => 'installed'),
  remove: jest.fn((_id: string) => undefined),
};
jest.mock('../src/speedLimits/packs', () => ({ getPackManager: () => mockManager }));

const t = drivingStrings.packs;

function entry(id: string, name: string, bytes: number, sha = 'a'): PackEntry {
  return {
    id,
    code: name.slice(0, 2).toUpperCase(),
    name,
    version: '2026-12-03',
    format: 1,
    bytes,
    gzipBytes: Math.round(bytes * 0.8),
    sha256: sha.repeat(64),
    bbox: [-100, 30, -90, 40],
  };
}

const TX = entry('texas', 'Texas', 4_000_000);
const DE = entry('delaware', 'Delaware', 126_000);
const NY = entry('new-york', 'New York', 1_700_000);

function installed(e: PackEntry, sha = e.sha256) {
  const { id, code, name, version, bytes, bbox } = e;
  return { id, code, name, version, sha256: sha, bytes, bbox };
}

describe('Settings → Offline speed limits', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettings.getState().resetAll();
    usePackStore.setState({
      installed: {},
      manifest: { generatedAt: 'x', states: [DE, NY, TX] },
      manifestCheckedAt: 0,
      jobs: {},
      failed: {},
      unavailable: false,
    });
  });

  it('opens from Settings → Driving while the sign is on', async () => {
    await render(<DrivingSettings />);
    await fireEvent.press(screen.getByTestId('setting-offline-limits'));
    expect(mockPush).toHaveBeenCalledWith('/offline-speed-limits');
  });

  it('lists every state with its download size, and downloads one on tap', async () => {
    await render(<OfflineSpeedLimitsScreen />);
    expect(mockManager.refreshManifest).toHaveBeenCalledWith(false);
    expect(screen.getByText('Delaware')).toBeTruthy();
    expect(screen.getByText(t.downloadSize('101 KB'))).toBeTruthy();
    expect(screen.getByText(t.downloadSize('3.2 MB'))).toBeTruthy();
    expect(screen.getByText(t.none)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pack-state-texas'));
    expect(mockManager.install).toHaveBeenCalledWith('texas', { user: true });
  });

  it('shows the states on the phone with their sizes, the storage used, and deletes one', async () => {
    usePackStore.setState({
      installed: { texas: installed(TX), delaware: installed(DE, 'b'.repeat(64)) },
    });
    await render(<OfflineSpeedLimitsScreen />);
    expect(screen.getByTestId('packs-storage')).toHaveTextContent(t.storage('4.1 MB'));
    expect(screen.getByText(t.installedDetail('4.0 MB', '2026-12-03'))).toBeTruthy();
    // Status on the download list: current, out of date.
    expect(screen.getByTestId('pack-state-texas')).toHaveTextContent(/Downloaded/);
    expect(screen.getByTestId('pack-state-delaware')).toHaveTextContent(/Update/);
    await fireEvent.press(screen.getByRole('button', { name: t.deleteLabel('Texas') }));
    expect(mockManager.remove).toHaveBeenCalledWith('texas');
  });

  it('shows a download in progress, and a failed one', async () => {
    usePackStore.setState({ jobs: { texas: 'downloading' }, failed: { delaware: true } });
    await render(<OfflineSpeedLimitsScreen />);
    expect(screen.getByTestId('pack-state-texas')).toHaveTextContent(/Downloading/);
    expect(screen.getByTestId('pack-state-delaware')).toHaveTextContent(
      new RegExp(t.status.failed),
    );
  });

  it('sets automatic downloads and Wi-Fi only, both on by default', async () => {
    await render(<OfflineSpeedLimitsScreen />);
    const autoSwitch = screen.getByRole('switch', { name: t.auto });
    const wifi = screen.getByRole('switch', { name: t.wifiOnly });
    expect(autoSwitch).toBeChecked();
    expect(wifi).toBeChecked();
    await fireEvent.press(wifi);
    expect(useSettings.getState().speedLimitPacksWifiOnly).toBe(false);
    await fireEvent.press(autoSwitch);
    expect(useSettings.getState().speedLimitPacksAuto).toBe(false);
  });

  it('says so when the list of states is unavailable, and can try again', async () => {
    usePackStore.setState({ manifest: null, unavailable: true });
    await render(<OfflineSpeedLimitsScreen />);
    expect(mockManager.refreshManifest).toHaveBeenCalledWith(true);
    expect(screen.getByText(t.unavailable)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('packs-retry'));
    expect(mockManager.refreshManifest).toHaveBeenLastCalledWith(true);
  });

  it('credits OpenStreetMap and follows a change of language', async () => {
    await render(<OfflineSpeedLimitsScreen />);
    expect(screen.getByText(/© OpenStreetMap contributors/)).toBeTruthy();
    await act(async () => useSettings.getState().set({ language: 'es' }));
    expect(screen.getByText('Límites de velocidad sin conexión')).toBeTruthy();
    await act(async () => useSettings.getState().set({ language: 'en' }));
  });
});
