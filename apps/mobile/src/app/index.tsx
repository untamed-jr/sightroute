import { MapScreen } from '../map/MapScreen';
import { useCarTripScreen } from '../nav/useCarTripScreen';
import { useLanguage } from '../i18n/language';

/** Home: the map of cameras around you. */
export default function Home() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  useCarTripScreen();
  return <MapScreen />;
}
