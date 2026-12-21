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
      'Muestra el límite publicado junto a tu velocidad, donde se conoce el límite. Sin ruta, lee el límite de los límites sin conexión guardados en este teléfono; donde no tienen la calle, envía tus últimas posiciones a Geoapify, a través del relé de Sightroute, para buscarla. No guardamos nada.',
    offlineLimits: 'Límites de velocidad sin conexión',
    offlineLimitsHint: 'Límites de velocidad guardados en este teléfono, por estado',
    warnOver: 'Avisar al superar el límite por',
    warnOverHint: 'Tu velocidad se pone en rojo',
    warnOverOption: (value: number, units: Units) =>
      `${value} ${units === 'imperial' ? 'mph' : 'km/h'}`,
    chime: 'Tono al superar el límite',
    chimeHint: 'Un tono cada vez que lo superas',
  },

  packs: {
    title: 'Límites de velocidad sin conexión',
    intro:
      'Límites de velocidad de OpenStreetMap, guardados en este teléfono estado por estado. Sin ruta, la señal de límite de velocidad los lee primero: al instante, sin señal y sin enviar tu posición a ningún lado. Donde no tienen la calle, la búsqueda en línea la completa.',
    auto: 'Descargar automáticamente',
    autoHint:
      'El estado en el que estás, un estado a menos de unos 30 km y los estados por los que pasa tu ruta',
    wifiOnly: 'Solo con Wi-Fi',
    wifiOnlyHint:
      'Las descargas automáticas esperan a tener Wi-Fi. Un estado que descargues aquí usa cualquier conexión.',
    onPhone: 'En este teléfono',
    none: 'Aún no hay estados descargados.',
    storage: (size: string) => `Espacio usado: ${size}`,
    installedDetail: (size: string, version: string) => `${size} · datos del ${version}`,
    delete: 'Eliminar',
    deleteLabel: (name: string) => `Eliminar ${name}`,
    deleteHint: 'Quita sus límites de velocidad de este teléfono',
    download: 'Descargar un estado',
    downloadSize: (size: string) => `Descargar ${size}`,
    downloadHint: 'Descarga sus límites de velocidad ahora, con cualquier conexión',
    status: {
      downloaded: 'Descargado',
      update: 'Actualizar',
      queued: 'En espera',
      downloading: 'Descargando',
      failed: 'Falló, inténtalo de nuevo',
    },
    unavailable: 'No se puede obtener la lista de estados en este momento.',
    retry: 'Reintentar',
    credit: 'Límites de velocidad © colaboradores de OpenStreetMap, bajo la Open Database License.',
    size: (bytes: number) =>
      bytes < 1_000_000
        ? `${Math.max(1, Math.round(bytes / 1000))} KB`
        : `${(bytes / 1_000_000).toFixed(1)} MB`,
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
