import { CarPlayModule } from '../../modules/carplay';
import { displayFrameClock, type FrameClock } from '../nav/frameClock';

/**
 * Frames for CarPlay's map, from the car's own display. `requestAnimationFrame` (and every short
 * timer) runs on the phone's display, which stops with the phone locked: the usual way to drive.
 * Falls back to it where the native clock is missing (tests, an older development build).
 */
export const carFrameClock: FrameClock = (tick) => {
  const native = CarPlayModule;
  if (!native || typeof native.setFrameClock !== 'function') return displayFrameClock(tick);
  const subscription = native.addListener('onFrame', tick);
  native.setFrameClock(true).catch(() => undefined);
  return () => {
    subscription.remove();
    native.setFrameClock(false).catch(() => undefined);
  };
};
