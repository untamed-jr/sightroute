import { useLocalSearchParams } from 'expo-router';

import { ShortcutRunner } from '../../shortcuts/ShortcutRunner';

/**
 * `sightroute://shortcut/<action>`: where Siri, the Shortcuts app and the widgets come in. The
 * actions are listed in `src/shortcuts/links.ts`.
 */
export default function ShortcutScreen() {
  const { action } = useLocalSearchParams<{ action?: string }>();
  return <ShortcutRunner action={action} />;
}
