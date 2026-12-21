import type { Units } from '@sightroute/core';

import type { drivingEn } from '../driving';
import type { Shape } from '../localize';

export const drivingEs: Shape<typeof drivingEn> = {
  settings: {
    section: 'Conducción',
    vehicle: 'Tu vehículo en el mapa',
    vehicleHint: 'Se muestra mientras sigues una ruta o usas el modo Conducir',
    puckNames: {
      dot: 'Punto',
      arrow: 'Flecha',
      car: 'Auto',
      sports: 'Auto deportivo',
      pickup: 'Camioneta',
      motorbike: 'Motocicleta',
    },
    speedLimit: 'Señal de límite de velocidad',
    speedLimitHint:
      'Muestra el límite publicado junto a tu velocidad, donde se conoce el límite. Sin ruta, envía tus últimas posiciones a Geoapify, a través del relé de Sightroute, para saber en qué calle estás. No guardamos nada.',
    warnOver: 'Avisar al superar el límite por',
    warnOverHint: 'Tu velocidad se pone en rojo',
    warnOverOption: (value: number, units: Units) =>
      `${value} ${units === 'imperial' ? 'mph' : 'km/h'}`,
    chime: 'Tono al superar el límite',
    chimeHint: 'Un tono cada vez que lo superas',
  },

  speed: {
    unit: { imperial: 'mph', metric: 'km/h' },
    signTop: 'LÍMITE',
    signBottom: 'MÁX.',
    label: (limit: number | null, speed: number | null, unit: string, over: boolean) =>
      [
        limit !== null ? `Límite de velocidad ${limit} ${unit}.` : null,
        speed !== null ? `Tu velocidad ${speed} ${unit}${over ? ', sobre el límite' : ''}.` : null,
      ]
        .filter((part) => part !== null)
        .join(' '),
  },

  share: {
    button: 'Compartir hora de llegada',
    buttonHint:
      'Abre la hoja para compartir con un mensaje único. Sin enlace, sin ubicación en vivo.',
    message: (destination: string, arrival: string) =>
      `Voy en camino a ${destination}, llegando alrededor de ${arrival} (Sightroute)`,
  },

  summary: {
    arrivedTitle: 'Has llegado',
    endedTitle: 'Viaje terminado',
    driveEndedTitle: 'Conducción terminada',
    destination: (name: string) => name,
    stats: (duration: string, distance: string) => `${duration} · ${distance}`,
    avoided: (baseline: number, passed: number, what: string) =>
      `${baseline} ${what} ${baseline === 1 ? 'estaba' : 'estaban'} cerca de la ruta más rápida; pasaste por ${passed}.`,
    passed: (count: number, what: string) => `Pasaste por ${count} ${what}.`,
    what: {
      alpr: ['lector de placas', 'lectores de placas'],
      speed: ['cámara de velocidad', 'cámaras de velocidad'],
      red_light: ['cámara de semáforo en rojo', 'cámaras de semáforo en rojo'],
      cameras: ['cámara', 'cámaras'],
    },
    done: 'Listo',
    doneHint: 'Vuelve al mapa',
  },
};
