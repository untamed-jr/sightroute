import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Camera } from '@sightroute/core';
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';

import {
  CAMERA_ALERT_INTERRUPTION,
  cameraNotificationContent,
  dismissCameraNotification,
  dismissLeftoverCameraNotifications,
  lockScreenAlertsSupported,
  postCameraNotification,
  requestLockScreenAlertPermission,
} from '../src/alerts/lockScreenAlerts';
import { notificationStrings } from '../src/i18n/notifications';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  dismissNotificationAsync: jest.fn(async () => undefined),
  getPresentedNotificationsAsync: jest.fn(async () => []),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getPermissionsAsync: jest.fn(async () => ({ granted: false })),
  getDevicePushTokenAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}));

const N = jest.mocked(Notifications);
const camera: Camera = { id: 'osm-n7', lat: 0, lon: 0, type: 'alpr' };

function appState(state: 'active' | 'background' | 'inactive') {
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true });
}

describe('Lock Screen and Apple Watch camera alerts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'ios';
    appState('background');
  });

  it('are offered on iPhone only', () => {
    expect(lockScreenAlertsSupported()).toBe(true);
    Platform.OS = 'android';
    expect(lockScreenAlertsSupported()).toBe(false);
    expect(postCameraNotification(camera, 480, 'imperial', true)).toBe(false);
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('never load the notifications module on Android, where it is not linked', async () => {
    Platform.OS = 'android';
    let loaded = false;
    let api: typeof import('../src/alerts/lockScreenAlerts') | undefined;
    jest.isolateModules(() => {
      jest.doMock('expo-notifications', () => {
        loaded = true;
        return {};
      });
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      api = require('../src/alerts/lockScreenAlerts') as typeof api;
    });
    expect(api!.postCameraNotification(camera, 480, 'imperial', true)).toBe(false);
    api!.dismissCameraNotification('osm-n7');
    await expect(api!.requestLockScreenAlertPermission()).resolves.toBe(false);
    expect(loaded).toBe(false);
  });

  it('post nothing while the app is on screen, where the voice and chime already play', () => {
    appState('active');
    expect(postCameraNotification(camera, 480, 'imperial', true)).toBe(false);
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('post nothing while the app is inactive, still on screen under Control Center or a call', () => {
    appState('inactive');
    expect(postCameraNotification(camera, 480, 'imperial', true)).toBe(false);
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('post a local notification at once in the background or on a locked phone', () => {
    for (const state of ['background'] as const) {
      jest.clearAllMocks();
      appState(state);
      expect(postCameraNotification(camera, 480, 'imperial', true)).toBe(true);
      expect(N.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
      expect(N.scheduleNotificationAsync).toHaveBeenCalledWith({
        identifier: 'camera:osm-n7',
        content: {
          title: 'License plate camera ahead',
          body: 'In 0.3 mi',
          sound: 'default',
          interruptionLevel: 'active',
        },
        trigger: null,
      });
    }
  });

  it('use the active interruption level, which needs no entitlement', () => {
    expect(CAMERA_ALERT_INTERRUPTION).toBe('active');
  });

  it('are silent while the trip is muted, and word distances in the chosen units', () => {
    expect(cameraNotificationContent({ ...camera, type: 'speed' }, 300, 'metric', false)).toEqual({
      title: 'Speed camera ahead',
      body: 'In 300 m',
      sound: false,
      interruptionLevel: 'active',
    });
  });

  it('never show a banner over the app itself', async () => {
    // A fresh copy of the module: the handler is set once, before the first notification.
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('../src/alerts/lockScreenAlerts') as {
        postCameraNotification: typeof postCameraNotification;
      };
      fresh.postCameraNotification(camera, 480, 'imperial', true);
    });
    expect(N.setNotificationHandler).toHaveBeenCalledTimes(1);
    const handler = N.setNotificationHandler.mock.calls[0]![0]!;
    await expect(handler.handleNotification({} as never)).resolves.toEqual({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    });
  });

  it('take the notification of a passed camera off the Lock Screen', () => {
    dismissCameraNotification('osm-n7');
    expect(N.dismissNotificationAsync).toHaveBeenCalledWith('camera:osm-n7');
  });

  it('take the camera notifications a killed app left behind off the Lock Screen at launch', async () => {
    const presented = (identifier: string) => ({ request: { identifier } });
    N.getPresentedNotificationsAsync.mockResolvedValueOnce([
      presented('camera:osm-n7'),
      presented('something-else'),
      presented('camera:osm-n8'),
    ] as never);
    await dismissLeftoverCameraNotifications();
    expect(N.dismissNotificationAsync.mock.calls).toEqual([['camera:osm-n7'], ['camera:osm-n8']]);
    // Reading what is shown needs no permission, and none is asked for.
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('leave notifications alone at launch off iPhone, and never throw', async () => {
    N.getPresentedNotificationsAsync.mockRejectedValueOnce(new Error('not linked'));
    await expect(dismissLeftoverCameraNotifications()).resolves.toBeUndefined();
    Platform.OS = 'android';
    await dismissLeftoverCameraNotifications();
    expect(N.getPresentedNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(N.dismissNotificationAsync).not.toHaveBeenCalled();
  });

  it('ask for permission to alert and sound, nothing more', async () => {
    await expect(requestLockScreenAlertPermission()).resolves.toBe(true);
    expect(N.requestPermissionsAsync).toHaveBeenCalledWith({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    });
    N.requestPermissionsAsync.mockResolvedValueOnce({ granted: false } as never);
    await expect(requestLockScreenAlertPermission()).resolves.toBe(false);
    N.requestPermissionsAsync.mockRejectedValueOnce(new Error('no'));
    await expect(requestLockScreenAlertPermission()).resolves.toBe(false);
  });

  it('never register for push: nothing leaves the phone', () => {
    postCameraNotification(camera, 480, 'imperial', true);
    expect(N.getDevicePushTokenAsync).not.toHaveBeenCalled();
    expect(N.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(notificationStrings.settingHint).toMatch(/phone/);
  });
});
