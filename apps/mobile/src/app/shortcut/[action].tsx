import { useLocalSearchParams } from 'expo-router';

import { ShortcutRunner } from '../../shortcuts/ShortcutRunner';
import { useLanguage } from '../../i18n/language';

/**
 * `sightroute://shortcut/<action>`: where Siri, the Shortcuts app and the widgets come in. The
 * actions are listed in `src/shortcuts/links.ts`.
 */
export default function ShortcutScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const { action } = useLocalSearchParams<{ action?: string }>();
  return <ShortcutRunner action={action} />;
}
