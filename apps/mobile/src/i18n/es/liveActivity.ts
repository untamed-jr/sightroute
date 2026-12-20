import type { liveActivityEn } from '../liveActivity';
import type { Shape } from '../localize';

export const liveActivityEs: Shape<typeof liveActivityEn> = {
  cameraNames: {
    alpr: 'Lector de placas',
    speed: 'Cámara de velocidad',
    red_light: 'Cámara de semáforo',
  },
  cameraIn: (cameraName: string, distance: string) => `${cameraName} en ${distance}`,
  stale: 'Abre Sightroute para continuar',
  setting: 'Mostrar el viaje en la pantalla de bloqueo',
  settingHint:
    'El próximo giro, la hora de llegada y los avisos de cámaras en la pantalla de bloqueo mientras conduces',
};
