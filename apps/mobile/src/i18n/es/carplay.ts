import type { carplayEn } from '../carplay';
import type { Shape } from '../localize';

export const carplayEs: Shape<typeof carplayEn> = {
  buttons: {
    search: 'Buscar',
    places: 'Lugares',
    end: 'Terminar',
    mute: 'Silenciar',
    unmute: 'Activar',
    ok: 'OK',
    dismiss: 'Descartar',
    go: 'Ir',
    cancel: 'Cancelar',
  },

  places: {
    title: 'Lugares',
    saved: 'Guardados',
    recent: 'Recientes',
    emptyTitle: 'Todavía no hay lugares guardados',
    emptySubtitle: 'Los lugares que busques aparecen aquí.',
  },

  results: {
    title: 'Resultados',
    emptyTitle: 'No se encontraron lugares',
    emptySubtitle: 'Prueba otra ortografía o agrega una ciudad.',
    unavailableTitle: 'La búsqueda no está disponible por ahora',
    unavailableSubtitle: 'Revisa tu conexión y vuelve a intentarlo.',
  },

  preview: {
    route: 'Ruta',
    via: (summary: string) => `Por ${summary}`,
  },

  planning: {
    unavailable: [
      'Las rutas no están disponibles por ahora. Inténtalo de nuevo en un momento.',
      'Rutas no disponibles',
    ],
    noRoute: ['No hay una ruta transitable a este lugar.', 'No se encontró una ruta'],
    noLocation: [
      'Activa la ubicación de Sightroute en tu iPhone para planificar una ruta.',
      'Activa la ubicación en el iPhone',
    ],
  },

  trip: {
    rerouting: 'Recalculando…',
    rerouteUnavailable: 'Sin conexión. No se puede recalcular.',
    locating: 'Buscando tu ubicación…',
    permission: [
      'Activa la ubicación de Sightroute en tu iPhone para iniciar la guía.',
      'Activa la ubicación en el iPhone',
    ],
    unavailable: ['Sightroute no puede obtener tu ubicación ahora.', 'Ubicación no disponible'],
  },

  setup: [
    'Abre Sightroute en tu iPhone para terminar de configurarlo.',
    'Termina la configuración en el iPhone',
  ],
};
