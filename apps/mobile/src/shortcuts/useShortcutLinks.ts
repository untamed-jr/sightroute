import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { ShortcutsModule } from '../../modules/shortcuts';
import { grantShortcut, parseShortcutLink, shortcutHref } from './links';

/** What the hand-off needs from the native module. */
export interface ShortcutsNative {
  /** The link Siri or Shortcuts left, once. Null when there is none. */
  consumePendingLink(): string | null;
  addListener(event: 'onLink', listener: () => void): { remove(): void };
}

/**
 * Whether this build was made with `SIGHTROUTE_SHORTCUTS=1` (app.config.ts puts it in `extra`).
 * The native module is linked into every iOS build, so its presence alone doesn't say.
 */
export function shortcutsBuilt(): boolean {
  const extra: unknown = Constants.expoConfig?.extra;
  return (
    typeof extra === 'object' &&
    extra !== null &&
    (extra as { shortcuts?: unknown }).shortcuts === true
  );
}

/**
 * Opens whatever link Siri or Shortcuts left for the app, and keeps listening for the next.
 *
 * An App Intent runs inside the app but before JavaScript may be listening for links (the app
 * can be started by the intent), so it does not open a URL: it leaves the link with the native
 * module, and this picks it up. Widget taps are ordinary links and reach expo-router directly.
 * Returns a function that stops listening.
 */
export function watchShortcutLinks(
  native: ShortcutsNative,
  open: (href: string) => void,
): () => void {
  const take = () => {
    let link: string | null;
    try {
      link = native.consumePendingLink();
    } catch {
      return;
    }
    const action = link ? parseShortcutLink(link) : null;
    if (!action) return;
    // Handed over in memory by the App Intent the driver ran, so it may act in one step.
    grantShortcut(action);
    open(shortcutHref(action));
  };
  take();
  const onLink = native.addListener('onLink', take);
  // A safety net: a link left while nothing was listening is found when the app comes forward.
  const onActive = AppState.addEventListener('change', (state) => {
    if (state === 'active') take();
  });
  return () => {
    onLink.remove();
    onActive.remove();
  };
}

/** Runs `watchShortcutLinks` once the app's screens exist (`ready`). */
export function useShortcutLinks(ready: boolean): void {
  const router = useRouter();
  useEffect(() => {
    if (!ready || !ShortcutsModule || !shortcutsBuilt()) return undefined;
    return watchShortcutLinks(ShortcutsModule, (href) => router.navigate(href));
  }, [ready, router]);
}
