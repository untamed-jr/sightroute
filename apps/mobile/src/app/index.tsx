import { MapScreen } from '../map/MapScreen';
import { useCarTripScreen } from '../nav/useCarTripScreen';

/** Home: the map of cameras around you. */
export default function Home() {
  useCarTripScreen();
  return <MapScreen />;
}
