import type { PuckStyle } from '../state/settings';

export type VehicleStyle = Exclude<PuckStyle, 'dot'>;

/** Map image names for the vehicle markers; distinct from the camera glyphs' names. */
export const PUCK_IMAGE_NAMES: Record<VehicleStyle, string> = {
  arrow: 'puck-arrow',
  car: 'puck-car',
  sports: 'puck-sports',
  pickup: 'puck-pickup',
  motorbike: 'puck-motorbike',
};

/** Rendered from brand/puck/*.svg by `node scripts/render-icons.mjs --pucks`. */
export const PUCK_IMAGES: Record<string, number> = {
  /* eslint-disable @typescript-eslint/no-require-imports */
  'puck-arrow': require('../../assets/puck/arrow.png') as number,
  'puck-car': require('../../assets/puck/car.png') as number,
  'puck-sports': require('../../assets/puck/sports.png') as number,
  'puck-pickup': require('../../assets/puck/pickup.png') as number,
  'puck-motorbike': require('../../assets/puck/motorbike.png') as number,
  /* eslint-enable @typescript-eslint/no-require-imports */
};
