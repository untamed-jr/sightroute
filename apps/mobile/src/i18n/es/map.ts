import type { Units } from '@sightroute/core';

import type { mapEn } from '../map';
import type { Shape } from '../localize';

export const mapEs: Shape<typeof mapEn> = {
  searchPlaceholder: 'Busca lugares o direcciones',
  searchLabel: 'Buscar',
  searchHint: 'Abre la búsqueda de un lugar o dirección',

  recenter: 'Mostrar mi ubicación',
  recenterHint: 'Centra el mapa en ti y te sigue',
  layers: 'Capas del mapa',
  layersHint: 'Elige qué cámaras se ven, el mapa de densidad y el tema del mapa',
  settings: 'Ajustes',

  nearby: (count: number, units: Units) =>
    `${count.toLocaleString('es-US')} ${count === 1 ? 'cámara' : 'cámaras'} a menos de ${
      units === 'metric' ? '1.6 km' : '1 milla'
    }`,
  nearbyShort: (count: number) => count.toLocaleString('es-US'),

  locationOff: {
    title: 'La ubicación está desactivada',
    body: 'Actívala para ver las cámaras cerca de ti.',
    action: 'Activar',
    actionHint: 'Pide acceso a la ubicación mientras usas la app',
  },

  settingsAlertTypesNote:
    'Esto elige sobre qué te avisamos. Las capas del mapa eligen lo que muestra el mapa.',

  // The credit line OpenStreetMap asks for, as written: kept in English.
  attribution: '© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap',
  attributionHint: 'Abre la página de derechos de autor y licencia de OpenStreetMap',
  // Geoapify's free plan asks for this wording: kept in English.
  poweredBy: 'Powered by Geoapify',
  poweredByHint: 'Abre el sitio web de Geoapify. Geoapify planifica las rutas y encuentra lugares.',
  placesOverture: 'Lugares: Overture Maps',
  placesOvertureHint:
    'Abre el sitio web de Overture Maps Foundation. Los negocios vienen de sus datos abiertos.',
  // These credits are worded as their providers ask: kept in English.
  searchByLocationiq: 'Search by LocationIQ.com',
  searchByLocationiqHint:
    'Abre el sitio web de LocationIQ. LocationIQ busca cuando Geoapify está ocupado.',
  osmData: '© OpenStreetMap contributors',
  openrouteservice: '© openrouteservice by HeiGIT | Data from OpenStreetMap',
  openrouteserviceHint:
    'Abre el sitio web de openrouteservice, que planifica las rutas cuando Geoapify está ocupado.',

  layersSheet: {
    title: 'Capas del mapa',
    cameras: 'Cámaras',
    camerasNote: 'Solo cambia lo que muestra el mapa. Los avisos se configuran en Ajustes.',
    heatmap: 'Densidad de cámaras',
    heatmapHint:
      'Sombrea dónde se agrupan las cámaras al alejar el mapa y luego pasa a los marcadores',
    theme: 'Tema del mapa',
    done: 'Listo',
  },

  cameraType: {
    alpr: 'Lector de placas',
    speed: 'Cámara de velocidad',
    red_light: 'Cámara de semáforo en rojo',
  },

  detail: {
    facing: 'Orientación',
    facingUnknown: 'Dirección no registrada',
    operator: 'Operador',
    source: 'Fuente',
    sourceValue: 'OpenStreetMap',
    report: 'Reportar una cámara que falta o está mal',
    reportHint: 'Abre el editor de OpenStreetMap en tu navegador',
    close: 'Cerrar',
  },

  compass: ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'],
  facingList: (words: string[]) =>
    words.length <= 1
      ? (words[0] ?? '')
      : `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`,

  panel: {
    title: 'Cámaras cerca de ti',
    empty: 'No hay cámaras a menos de 5 millas.',
    emptyMetric: 'No hay cámaras a menos de 8 km.',
    noLocation: 'Activa la ubicación para ver las cámaras a tu alrededor.',
    loading: 'Cargando datos de cámaras…',
    item: (type: string, distance: string, facing?: string) =>
      facing ? `${type}, a ${distance}, mirando al ${facing}` : `${type}, a ${distance}`,
  },
};
