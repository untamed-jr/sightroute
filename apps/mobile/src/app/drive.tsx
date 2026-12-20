import { ShortcutRunner } from '../shortcuts/ShortcutRunner';

/** `sightroute://drive`: starts Drive, the camera alerts with no route. */
export default function DriveLinkScreen() {
  return <ShortcutRunner action="drive" />;
}
