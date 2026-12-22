import type { CameraType, PlaceCategory, RoadAvoid } from '@sightroute/core';

import type { routingEn } from '../routing';
import type { Shape } from '../localize';

const ROAD_AVOID_NAMES: Record<RoadAvoid, string> = {
  tolls: 'peajes',
  highways: 'autopistas',
  ferries: 'transbordadores',
};

const CAMERA_TYPE_ORDER: readonly CameraType[] = ['alpr', 'speed', 'red_light'];
const CAMERA_TYPE_WORDS: Record<CameraType, [string, string]> = {
  alpr: ['lector de placas', 'lectores de placas'],
  speed: ['cámara de velocidad', 'cámaras de velocidad'],
  red_light: ['cámara de semáforo en rojo', 'cámaras de semáforo en rojo'],
};

export const routingEs: Shape<typeof routingEn> = {
  search: {
    placeholder: 'Busca un lugar o una dirección',
    stopPlaceholder: 'Busca una parada en el camino',
    stopResultHint: 'Agrega este lugar como parada de tu viaje.',
    stopNotAddedTitle: 'No se pudo agregar esta parada',
    stopNotAddedBody: 'Ya está en tu viaje, o el viaje ya tiene 3 paradas.',
    inputLabel: 'Buscar',
    clear: 'Borrar búsqueda',
    home: 'Casa',
    work: 'Trabajo',
    setHomeHint: 'Mantén presionado un resultado para fijarlo como Casa',
    setWorkHint: 'Mantén presionado un resultado para fijarlo como Trabajo',
    recents: 'Recientes',
    searching: 'Buscando…',
    noResults: 'No se encontraron lugares. Prueba otra ortografía o agrega una ciudad.',
    unavailableTitle: 'La búsqueda no está disponible por ahora',
    unavailableBody: 'Revisa tu conexión. El mapa y los avisos de cámaras siguen funcionando.',
    retry: 'Intentar de nuevo',
    resultHint:
      'Planifica una ruta hasta aquí. Mantén presionado para guardarlo como Casa o Trabajo.',
    saveTitle: (name: string) => `Guardar “${name}”`,
    setAsHome: 'Fijar como Casa',
    setAsWork: 'Fijar como Trabajo',
    removeTitle: (which: string) => `¿Quitar ${which}?`,
    remove: 'Quitar',
    privacyNote:
      'Las búsquedas pasan por el relé de Sightroute, que no guarda nada sobre ti, así que Geoapify (o LocationIQ, cuando Geoapify está ocupado) ve solo las palabras y una zona de alrededor de 1 km, no quién eres. Los nombres de negocios también se buscan en la copia propia de Sightroute de Overture Maps. Una búsqueda idéntica puede responderse desde una caché compartida durante una hora como máximo.',
    categoriesLabel: 'Buscar cerca',
    categories: {
      gas: 'Gasolina',
      food: 'Comida',
      coffee: 'Café',
      ev_charging: 'Carga para autos eléctricos',
      parking: 'Estacionamiento',
      groceries: 'Supermercado',
    } satisfies Record<PlaceCategory, string>,
    categoryHint: 'Lista lugares de este tipo cerca de ti, del más cercano al más lejano',
    categoryLoading: 'Buscando lugares cercanos…',
    categoryEmpty: 'No se encontró nada de este tipo cerca.',
    categoryNoLocationTitle: 'Activa la ubicación para buscar lugares cercanos',
    categoryNoLocationBody:
      'Sightroute envía solo tu ubicación aproximada, con un margen de alrededor de un kilómetro, para encontrarlos.',
    turnOnLocation: 'Activar ubicación',
    businessResultLabel: (category?: string, distance?: string, address?: string) =>
      [category, distance, address].filter(Boolean).join(' · '),
    categoryResultLabel: (distance: string, label?: string) =>
      label ? `${distance} · ${label}` : distance,
    categoryPrivacyNote:
      'Los lugares cercanos se buscan con tu ubicación aproximada (a alrededor de 1 km) a través del mismo relé que la búsqueda. Las distancias se calculan en tu teléfono.',
  },

  route: {
    to: 'A',
    privacyRoute: 'Ruta privada',
    privacyRouteHint:
      'Planifica rodeando las cámaras lectoras de placas cuando hay una ruta lo bastante cerca',
    privacyRouteHintAll:
      'Planifica rodeando las cámaras lectoras de placas, de velocidad y de semáforo cuando puede',
    go: 'Ir',
    goHint: 'Inicia la guía paso a paso en la ruta seleccionada',
    loading: 'Buscando rutas…',
    showRoutes: 'Mostrar rutas',
    showRoutesBody:
      'Se abrió desde un enlace. Mostrar rutas planifica el viaje desde donde estás, lo que envía tu ubicación y este lugar a nuestro servicio de rutas.',
    unavailableTitle: 'Las rutas no están disponibles por ahora',
    unavailableBody:
      'Sightroute no pudo conectarse con su servicio de rutas. El mapa y los avisos de cámaras siguen funcionando.',
    noRouteTitle: 'No se encontró una ruta',
    noRouteBody: 'No hay una ruta transitable a este lugar. Prueba con una dirección cercana.',
    noLocationTitle: 'Activa la ubicación para planificar una ruta',
    noLocationBody:
      'Sightroute necesita tu ubicación mientras usas la app para planificar desde donde estás.',
    turnOnLocation: 'Activar ubicación',
    retry: 'Intentar de nuevo',
    noLiveTraffic: 'Los tiempos son estimados y no incluyen el tráfico en vivo.',
    fastest: 'Más rápida',
    recommendedPrivacy: 'Ruta privada',
    arrive: (clock: string) => `Llegada ${clock}`,
    camerasUnknown: 'Datos de cámaras no disponibles',
    cameras: (n: number) => (n === 0 ? 'Sin cámaras' : `${n} ${n === 1 ? 'cámara' : 'cámaras'}`),
    avoids: (avoided: number, total: number, extraMinutes: number) =>
      `Evita ${avoided} de ${total} ${total === 1 ? 'cámara' : 'cámaras'} · ${
        extraMinutes > 0 ? `+${extraMinutes} min` : 'sin tiempo extra'
      }`,
    unavoidable: (n: number) =>
      n === 1
        ? 'No se puede evitar 1 cámara en este viaje'
        : `No se pueden evitar ${n} cámaras en este viaje`,
    degradedTitle: 'No se pudo terminar de buscar una Ruta privada',
    degradedBody: 'Se muestra la mejor ruta encontrada hasta ahora.',
    degradedBodyRateLimited:
      'Sightroute está ocupado ahora. Se muestra la mejor ruta encontrada hasta ahora.',
    degradedBodyNetwork: 'Se cortó la conexión. Se muestra la mejor ruta encontrada hasta ahora.',
    avoiding: (features: readonly RoadAvoid[]) => {
      const names = features.map((f) => ROAD_AVOID_NAMES[f]);
      const list =
        names.length <= 1
          ? (names[0] ?? '')
          : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
      return `Evitando ${list}`;
    },
    cardLabel: (parts: string[]) => parts.filter(Boolean).join(', '),
    selectHint: 'Selecciona esta ruta',
    listLabel: 'Rutas',
    mapLabel: 'Mapa de las rutas',
    stops: 'Paradas',
    stopNumber: (n: number) => `Parada ${n}`,
    addStop: 'Agregar parada',
    addStopHint: 'Busca un lugar donde parar en el camino, como gasolina o comida',
    stopsFull: 'Hasta 3 paradas',
    removeStop: (name: string) => `Quitar la parada ${name}`,
    moveStopUp: (name: string) => `Mover ${name} antes`,
    moveStopDown: (name: string) => `Mover ${name} después`,
  },

  compare: {
    title: 'Comparar',
    fastest: 'Más rápida',
    privacy: 'Privada',
    option: (name: string, duration: string, cameras: number, extra: number, privacy: boolean) =>
      `${name} · ${duration} · ${
        cameras === 0 ? 'sin cámaras' : `${cameras} ${cameras === 1 ? 'cámara' : 'cámaras'}`
      }${privacy ? (extra > 0 ? ` (+${extra} min)` : ' (sin tiempo extra)') : ''}`,
    optionNoCameras: (name: string, duration: string) => `${name} · ${duration}`,
    byType: (counts: Record<CameraType, number>) =>
      CAMERA_TYPE_ORDER.filter((type) => counts[type] > 0)
        .map((type) => {
          const [one, many] = CAMERA_TYPE_WORDS[type];
          return `${counts[type]} ${counts[type] === 1 ? one : many}`;
        })
        .join(', '),
    extra: (minutes: number) => (minutes > 0 ? `+${minutes} min` : 'Sin tiempo extra'),
    compareButton: 'Comparar con la Ruta privada',
    compareHint:
      'Planifica una ruta que rodea los lectores de placas para que elijas entre las dos',
    comparing: 'Buscando una Ruta privada…',
    compareFailed:
      'No se pudo encontrar una Ruta privada para comparar. La ruta más rápida está lista.',
    samePrivacy: 'La ruta más rápida ya tiene la menor cantidad de cámaras.',
    selectHint: 'Selecciona esta ruta',
  },
};
