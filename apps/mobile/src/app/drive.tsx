import { ShortcutRunner } from '../shortcuts/ShortcutRunner';
import { useLanguage } from '../i18n/language';

/** `sightroute://drive`: starts Drive, the camera alerts with no route. */
export default function DriveLinkScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  return <ShortcutRunner action="drive" />;
}
