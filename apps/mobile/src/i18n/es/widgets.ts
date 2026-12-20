import type { Units } from '@sightroute/core';

import type { widgetEn } from '../widgets';
import type { Shape } from '../localize';

/**
 * `native` is the widget's own wording (gallery name and description, and what it shows before the
 * app has written a snapshot). The widget extension reads it from Swift, so the Spanish here is
 * the proposed translation (docs/shortcuts-and-widgets.md). Everything else reaches the widget
 * in the snapshot, already in Spanish.
 */
export const widgetEs: Shape<typeof widgetEn> = {
  countCaption: (count: number, units: Units) =>
    `${count === 1 ? 'cámara' : 'cámaras'} a menos de ${units === 'metric' ? '1.6 km' : '1 milla'}`,
  noCount: 'Abre Sightroute para contar las cámaras cerca de ti',
  routeHome: 'Ruta privada a casa',
  drive: 'Conducir',

  native: {
    galleryName: 'Cámaras cerca de ti',
    galleryDescription:
      'Cámaras a menos de una milla la última vez que se abrió Sightroute. Un toque para Conducir o para la Ruta privada a casa.',
    countCaption: 'cámaras a menos de 1 milla',
    noCount: 'Abre Sightroute para contar las cámaras cerca de ti',
    routeHome: 'Ruta privada a casa',
    drive: 'Conducir',
  },
};
