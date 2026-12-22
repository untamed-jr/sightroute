import { useTripHub } from '../nav/tripHub';
import { useTripSession } from '../nav/useTripSession';
import { SurfaceScheme } from '../theme/useTheme';
import { CarPlayMap } from './CarPlayMap';
import { useCarPlayUi } from './uiStore';

/**
 * Runs a trip started in the car: the same session the phone's trip screen runs (location,
 * guidance, rerouting, camera alerts and voice), published to the trip hub. It draws nothing.
 */
function CarTripHost() {
  useTripSession('route', 'carplay');
  return null;
}

/**
 * The root of the CarPlay surface: the map, and the host of a trip started in the car.
 *
 * This is a second React Native surface on the same JavaScript runtime as the phone UI, so it
 * shares every store with it. It does not depend on the phone UI: when the car launches the app
 * the phone's screens are not mounted at all.
 */
export function CarPlayRoot() {
  const carTrip = useTripHub((s) => s.carTrip);
  const scheme = useCarPlayUi((s) => s.scheme);
  return (
    <>
      {/* The car's light or dark, which can differ from the phone's. */}
      <SurfaceScheme value={scheme}>
        <CarPlayMap />
      </SurfaceScheme>
      {carTrip ? <CarTripHost key={carTrip.id} /> : null}
    </>
  );
}
