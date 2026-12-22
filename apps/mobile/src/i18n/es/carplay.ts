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
      'La ubicación está desactivada para Sightroute y no se puede planificar la ruta.',
      'Ubicación desactivada',
    ],
  },

  trip: {
    rerouting: 'Recalculando…',
    rerouteUnavailable: 'Sin conexión. No se puede recalcular.',
    locating: 'Buscando tu ubicación…',
    permission: [
      'La ubicación está desactivada para Sightroute y no se puede iniciar la guía.',
      'Ubicación desactivada',
    ],
    unavailable: ['Sightroute no puede obtener tu ubicación ahora.', 'Ubicación no disponible'],
  },

  location: {
    needed: [
      'Sightroute necesita acceso a la ubicación para las rutas y los avisos de cámaras. El mapa y la búsqueda sí funcionan.',
      'Falta acceso a la ubicación para rutas y avisos.',
      'Falta acceso a la ubicación',
    ],
    off: [
      'La ubicación está desactivada para Sightroute. El mapa y la búsqueda funcionan, pero no las rutas ni los avisos de cámaras.',
      'Ubicación desactivada: sin rutas ni avisos.',
      'Ubicación desactivada',
    ],
  },
};
