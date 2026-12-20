import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Alert, View } from 'react-native';

import { shortcutsStrings } from '../i18n/shortcuts';
import { requestRecenter } from '../map/recenterRequests';
import { useTripHub } from '../nav/tripHub';
import { usePlaces, usePlacesHydrated } from '../state/places';
import { useTrip } from '../state/trip';
import { useTheme } from '../theme/useTheme';
import { resolveShortcut, takeShortcutGrant, type ShortcutOutcome } from './links';

type Router = ReturnType<typeof useRouter>;

function back(router: Router): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/**
 * Carries out what `resolveShortcut` decided. This screen is always replaced or closed.
 *
 * `askFirst`: the link came from outside the app (any web page or app can open one), not from
 * Siri's in-memory hand-off. Then nothing that sends data or tracks location happens without a
 * tap: a route opens the preview with the destination filled in but plans only on Show routes,
 * and Drive asks "Start Drive?" first. Showing the map around the driver sends nothing.
 */
export function performShortcut(outcome: ShortcutOutcome, router: Router, askFirst = false): void {
  switch (outcome.kind) {
    case 'route':
      useTrip.getState().setDestination(outcome.destination, { planOnTap: askFirst });
      router.replace({ pathname: '/route', params: { privacy: '1' } });
      return;
    case 'drive': {
      const start = () => router.replace({ pathname: '/navigate', params: { mode: 'drive' } });
      if (!askFirst) {
        start();
        return;
      }
      const c = shortcutsStrings.confirmDrive;
      const home = () => router.replace('/');
      Alert.alert(
        c.title,
        c.body,
        [
          { text: c.cancel, style: 'cancel', onPress: home },
          { text: c.start, onPress: start },
        ],
        { cancelable: true, onDismiss: home },
      );
      return;
    }
    case 'map':
      requestRecenter();
      if (router.canDismiss()) router.dismissTo('/');
      else router.replace('/');
      return;
    case 'explain':
      if (outcome.goTo === 'search') router.replace('/search');
      else back(router);
      Alert.alert(outcome.message.title, outcome.message.body, [{ text: shortcutsStrings.ok }]);
      return;
    case 'back':
      back(router);
      return;
    case 'home':
      router.replace('/');
  }
}

/**
 * The screen behind `sightroute://shortcut/<action>` and `sightroute://drive`: it shows nothing,
 * does what the link asked once saved places are read, and hands over to the screen that does
 * the work. Asked for through Siri or the Shortcuts app (in memory), it acts in one step; opened
 * as a link, it waits for a tap before anything is sent or tracked (`performShortcut`).
 */
export function ShortcutRunner({ action }: { action: string | undefined }) {
  const { colors } = useTheme();
  // The hook, not the global `router`: a link that starts the app runs this before the global
  // one is ready.
  const router = useRouter();
  const hydrated = usePlacesHydrated();
  const done = useRef(false);

  useEffect(() => {
    if (!hydrated || done.current) return;
    done.current = true;
    const { home, work } = usePlaces.getState();
    const { navigating, driving } = useTrip.getState();
    const tripActive = navigating || driving || useTripHub.getState().carTrip !== null;
    // Only Siri's hand-off vouches for an action; a link, from anywhere, asks first.
    const askFirst = !takeShortcutGrant(action);
    performShortcut(resolveShortcut(action, { home, work, tripActive }), router, askFirst);
  }, [hydrated, action, router]);

  return <View style={{ flex: 1, backgroundColor: colors.background }} testID="shortcut-runner" />;
}
