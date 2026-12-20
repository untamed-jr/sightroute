import { formatDistance, type Camera, type Units } from '@sightroute/core';
import type * as NotificationsModule from 'expo-notifications';
import { AppState, Platform } from 'react-native';

import { notificationStrings } from '../i18n/notifications';

/**
 * How a camera notification interrupts. `timeSensitive` would break through Focus and the
 * notification summary, but as we understand it iOS honors it only for apps with the Time
 * Sensitive Notifications capability (an entitlement), local notifications included; we could
 * not confirm that in Apple's docs, so check before switching. A new entitlement also fails to
 * sign until the provisioning profile has it (as with CarPlay). `active` needs nothing: it lights
 * the screen, can sound, and is mirrored to a paired Apple Watch. It doesn't break through a
 * Focus, such as Driving, that silences Sightroute.
 */
export const CAMERA_ALERT_INTERRUPTION = 'active' as const;

/** The camera alert's own notification, so a passed camera's can be taken off the Lock Screen. */
function notificationId(cameraId: string): string {
  return `camera:${cameraId}`;
}

/**
 * Offered on iPhone only, where iOS mirrors a notification to a paired Apple Watch. Android
 * already shows the trip in its own notification, and doesn't link expo-notifications.
 */
export function lockScreenAlertsSupported(): boolean {
  return Platform.OS === 'ios';
}

let loaded: typeof NotificationsModule | null | undefined;

/**
 * expo-notifications, loaded on first use on iPhone only. It is linked into iOS builds only
 * (`expo.autolinking.android.exclude` in package.json): its Android side brings Firebase Cloud
 * Messaging, which an app with no push notifications has no use for, and importing it there
 * would fail for want of its native module.
 */
function notifications(): typeof NotificationsModule | null {
  if (!lockScreenAlertsSupported()) return null;
  if (loaded === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = require('expo-notifications') as typeof NotificationsModule;
    } catch {
      loaded = null;
    }
  }
  return loaded;
}

let handlerSet = false;

/**
 * With the app on screen nothing is posted, but in case one is delivered just as the app comes
 * back, it is never shown over the app, where the card, chime and voice already alert. Without
 * a handler, expo-notifications would show it with a sound.
 */
function ensureForegroundHandler(Notifications: typeof NotificationsModule): void {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** What a camera notification says: "License plate camera ahead", "In 0.3 mi". */
export function cameraNotificationContent(
  camera: Camera,
  distanceMeters: number,
  units: Units,
  sound: boolean,
) {
  return {
    title: notificationStrings.title(camera.type),
    body: notificationStrings.body(formatDistance(distanceMeters, units)),
    // A notification with no sound may reach the watch without a tap.
    sound: sound ? ('default' as const) : false,
    interruptionLevel: CAMERA_ALERT_INTERRUPTION,
  };
}

/**
 * Posts a camera alert as a local notification, right away, when the app is in the background
 * or the phone is locked. iOS shows it on the Lock Screen and mirrors it to a paired Apple
 * Watch. Never while the app is on screen. Made on the phone, by the phone: no push service,
 * no server, nothing sent anywhere.
 *
 * Fire and forget: returns whether one was posted, and never throws.
 */
export function postCameraNotification(
  camera: Camera,
  distanceMeters: number,
  units: Units,
  sound: boolean,
): boolean {
  if (!lockScreenAlertsSupported() || AppState.currentState === 'active') return false;
  const Notifications = notifications();
  if (!Notifications) return false;
  ensureForegroundHandler(Notifications);
  Notifications.scheduleNotificationAsync({
    identifier: notificationId(camera.id),
    content: cameraNotificationContent(camera, distanceMeters, units, sound),
    trigger: null,
  }).catch(() => undefined);
  return true;
}

/** Takes a camera's notification off the Lock Screen and the watch, if it is there. */
export function dismissCameraNotification(cameraId: string): void {
  notifications()
    ?.dismissNotificationAsync(notificationId(cameraId))
    .catch(() => undefined);
}

/**
 * Asks to show notifications with a sound (no badge). Only called when the driver turns the
 * setting on. Resolves to whether they are allowed; never rejects.
 */
export async function requestLockScreenAlertPermission(): Promise<boolean> {
  const Notifications = notifications();
  if (!Notifications) return false;
  try {
    const result = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    });
    return result.granted;
  } catch {
    return false;
  }
}
