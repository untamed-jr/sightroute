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
const CAMERA_ID_PREFIX = 'camera:';
function notificationId(cameraId: string): string {
  return `${CAMERA_ID_PREFIX}${cameraId}`;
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
  // Only in the background (the app off screen, or the phone locked). `inactive` is the app still
  // on screen under Control Center, a call banner or the app switcher, where the card, chime and
  // voice alert as usual; a notification then would come too, or be lost behind the overlay.
  if (!lockScreenAlertsSupported() || AppState.currentState !== 'background') return false;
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
 * Takes away the camera notifications a previous run left on the Lock Screen and the watch: a
 * passed camera's notification is dismissed during the trip, but nothing does that once the app
 * has been killed. Called at launch, like `endLeftoverLiveActivity`. iPhone only, and only when
 * the module is linked; reads what is shown, which needs no permission, and asks for none.
 * Leaves every other notification alone. Never rejects.
 */
export async function dismissLeftoverCameraNotifications(): Promise<void> {
  const Notifications = notifications();
  if (!Notifications) return;
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    for (const n of shown) {
      const id = n.request.identifier;
      if (id.startsWith(CAMERA_ID_PREFIX)) {
        Notifications.dismissNotificationAsync(id).catch(() => undefined);
      }
    }
  } catch {
    // Not linked in this build, or nothing to read: nothing to take away.
  }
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
