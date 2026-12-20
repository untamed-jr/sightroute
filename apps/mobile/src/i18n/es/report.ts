import type { reportEn } from '../report';
import type { Shape } from '../localize';

export const reportEs: Shape<typeof reportEn> = {
  spot: {
    title: 'Este lugar',
    pinButton: 'Reportar una cámara o guardar el estacionamiento',
    pinHint: 'Abre opciones para el centro del mapa',
    wherePin: 'Un reporte o un lugar de estacionamiento se coloca en el marcador del mapa.',
    whereSplit: 'Un reporte se coloca en el marcador del mapa. “Estacioné aquí” usa tu ubicación.',
    pinHintLongPress: 'También puedes mantener presionado el mapa',
    report: 'Reportar una cámara aquí',
    reportHint: 'Publica una nota pública en OpenStreetMap',
    parked: 'Estacioné aquí',
    parkedHint: 'Guarda este lugar solo en tu teléfono',
    close: 'Cerrar',
  },

  explainer: {
    title: 'Antes de reportar',
    body: 'Esto publica una nota pública y anónima en OpenStreetMap en este lugar. Los voluntarios de OSM la revisan. Tu nota y su ubicación son públicas; Sightroute no guarda una copia.',
    ip: 'OpenStreetMap recibe la dirección IP de tu teléfono cuando se envía la nota, como en cualquier sitio web.',
    continue: 'Entiendo, continuar',
    cancel: 'Cancelar',
  },

  form: {
    missingTitle: 'Reportar una cámara que falta',
    goneTitle: 'Esta cámara ya no está o está mal',
    goneIntro: (type: string) =>
      `${type}. Cuéntales a los voluntarios de OpenStreetMap lo que viste.`,
    type: 'Tipo de cámara',
    facing: '¿Hacia dónde mira? (opcional)',
    comment: 'Comentario (opcional)',
    commentPlaceholder: 'Por ejemplo: en el poste junto a la gasolinera',
    commentHint: 'Una nota corta para los mapeadores. Será pública.',
    notice: 'Pública y anónima. Se publica en OpenStreetMap.',
    send: 'Enviar a OpenStreetMap',
    sendHint: 'Crea una nota pública que no puedes editar desde aquí',
    sending: 'Enviando…',
    cancel: 'Cancelar',
  },

  types: {
    alpr: 'Lector de placas',
    speed: 'Velocidad',
    red_light: 'Semáforo en rojo',
  },

  facing: {
    north: 'N',
    east: 'E',
    south: 'S',
    west: 'O',
    unsure: 'No sé',
  },
  facingLabel: {
    north: 'Norte',
    east: 'Este',
    south: 'Sur',
    west: 'Oeste',
    unsure: 'No sé',
  },

  done: {
    title: 'Gracias',
    body: 'Tu nota está en OpenStreetMap. Los voluntarios la revisarán.',
    link: 'Ver tu nota en OpenStreetMap',
    linkHint: 'Abre la nota en tu navegador',
    close: 'Listo',
  },

  timeAgo: {
    justNow: 'justo ahora',
    minutes: (n: number) => `hace ${n} ${n === 1 ? 'minuto' : 'minutos'}`,
    hours: (n: number) => `hace ${n} ${n === 1 ? 'hora' : 'horas'}`,
    days: (n: number) => `hace ${n} ${n === 1 ? 'día' : 'días'}`,
  },

  errors: {
    title: 'No se pudo enviar el reporte',
    network: 'Sin conexión con OpenStreetMap. Revisa tu internet y vuelve a intentarlo.',
    rate_limited: 'OpenStreetMap está ocupado ahora. Inténtalo de nuevo en unos minutos.',
    rejected: 'OpenStreetMap no aceptó la nota. Inténtalo más tarde.',
    server: 'OpenStreetMap tuvo un problema. Inténtalo de nuevo en unos minutos.',
    bad_response:
      'Es posible que la nota se haya enviado, pero OpenStreetMap no lo confirmó. Revisa antes de volver a intentarlo.',
    limit: (minutes: number) =>
      `Enviaste 5 reportes en la última hora. Este límite mantiene OpenStreetMap ordenado. Inténtalo de nuevo en ${minutes} ${
        minutes === 1 ? 'minuto' : 'minutos'
      }.`,
    retry: 'Intentar de nuevo',
  },

  parking: {
    saveTitle: 'Dónde estacioné',
    notePlaceholder: 'Nivel 3, fila B (opcional)',
    noteLabel: 'Nota (opcional)',
    save: 'Guardar este lugar',
    saveHint: 'Se guarda solo en tu teléfono. Se borra solo después de 7 días.',
    saved: 'Lugar de estacionamiento guardado',
    markerLabel: 'Auto estacionado',
    placeName: 'Mi auto estacionado',
    placeLabel: (note?: string) => (note ? `Mi auto estacionado, ${note}` : 'Mi auto estacionado'),
    markerHint: 'Muestra las opciones de tu lugar de estacionamiento',
    sheetTitle: 'Tu auto estacionado',
    savedAgo: (when: string) => `Guardado ${when}`,
    route: 'Ruta a mi auto',
    routeHint: 'Abre la vista previa de la ruta',
    clear: 'Borrar lugar de estacionamiento',
    clearHint: 'Lo quita de tu teléfono',
    close: 'Cerrar',
    offerTitle: '¿Guardar aquí el lugar de estacionamiento?',
    offerBody: 'Se recuerda solo en tu teléfono y se borra después de 7 días.',
    offerYes: 'Guardar aquí el lugar de estacionamiento',
    offerSaved: 'Lugar de estacionamiento guardado',
  },
};
