import type { navEn } from '../nav';
import type { Shape } from '../localize';

export const navEs: Shape<typeof navEn> = {
  cameraNames: {
    alpr: 'Cámara de placas',
    speed: 'Cámara de velocidad',
    red_light: 'Cámara de semáforo en rojo',
  },

  cameraAhead: (cameraName: string, distance: string) => `${cameraName} adelante, a ${distance}`,
  guidanceIn: (distance: string, instruction: string) => `En ${distance}, ${instruction}`,
  destinationAhead: (distance: string) => `Tu destino está a ${distance}.`,
  arrivedSpoken: 'Has llegado.',
  voiceTestSpoken: 'Así suena Sightroute. Las indicaciones usan esta voz.',
  stopReachedSpoken: 'Has llegado a tu parada.',
  stopAhead: (distance: string) => `Tu parada está a ${distance}.`,
  nextStop: (name: string) => `Próxima parada: ${name}`,

  alertCard: {
    ahead: 'adelante',
    dismissLabel: 'Descartar aviso de cámara',
    dismissHint: 'Oculta este aviso. Se te sigue avisando de la próxima cámara.',
  },

  banner: {
    then: 'Luego',
    arriving: 'Llegando',
    arrivingAtStop: (name?: string) => (name ? `Parada: ${name}` : 'Tu parada'),
    starting: 'Buscando tu ubicación…',
    continueOn: (street: string) => `Continúa por ${street}`,
    accessibility: (distance: string, instruction: string) => `En ${distance}, ${instruction}`,
  },

  tripBar: {
    arrival: 'Llegada',
    timeLeft: 'Tiempo',
    distanceLeft: 'Distancia',
    // Short, so the labels beside the button fit; screen readers hear endTripLabel.
    end: 'Fin',
    endTripLabel: 'Terminar viaje',
    endDriveLabel: 'Terminar modo Conducir',
    endHint: 'Detiene la guía y las actualizaciones de ubicación',
  },

  endConfirm: {
    title: '¿Terminar este viaje?',
    driveTitle: '¿Terminar el modo Conducir?',
    body: 'Se detienen la guía, los avisos de cámaras y las actualizaciones de ubicación.',
    confirm: 'Terminar viaje',
    driveConfirm: 'Terminar Conducir',
    cancel: 'Seguir',
  },

  controls: {
    mute: 'Silenciar voz y sonidos',
    unmute: 'Activar voz y sonidos',
    recenter: 'Recentrar el mapa',
  },

  status: {
    stopReached: (stop: string, next: string) => `Llegaste a ${stop} · sigue ${next}`,
    rerouting: 'Recalculando…',
    rerouteUnavailable: 'Sin conexión — no se puede recalcular',
    rerouteDegraded: 'No se pudo terminar la Ruta privada — se usa la mejor ruta encontrada',
    camerasLoading: 'Los datos de cámaras aún se están cargando',
    camerasUnavailable: 'Datos de cámaras no disponibles — los avisos están desactivados',
    weakGps: 'Esperando una señal GPS más clara',
  },

  drive: {
    title: 'Modo Conducir',
    subtitle: 'Los avisos de cámaras están activados',
    autoSubtitle: 'Activado porque estás conduciendo. Se apaga solo al estacionar.',
    speedUnit: { imperial: 'mph', metric: 'km/h' },
    speedLabel: (speed: string, unit: string) => `Velocidad ${speed} ${unit}`,
    nextCamera: 'Próxima cámara',
    noCameraAhead: 'No hay cámaras cerca adelante',
    cameraIn: (cameraName: string, distance: string) => `${cameraName} en ${distance}`,
  },

  turnList: {
    title: 'Próximos giros',
    empty: 'No hay más giros',
  },

  arrived: {
    title: 'Has llegado',
    body: (place: string) => place,
    done: 'Listo',
  },

  errors: {
    noRouteTitle: 'No hay una ruta seleccionada',
    noRouteBody: 'Elige primero un destino y una ruta.',
    permissionTitle: 'La ubicación está desactivada',
    permissionBody:
      'Sightroute necesita tu ubicación mientras usas la app para guiarte y avisarte de las cámaras. Tu ubicación se queda en tu teléfono para los avisos.',
    locationTitle: 'No se pudo obtener tu ubicación',
    locationBody: 'Revisa que los Servicios de ubicación estén activados y vuelve a intentarlo.',
    back: 'Volver al mapa',
    openSettings: 'Abrir Ajustes',
  },

  notification: {
    navigateTitle: 'Sightroute está guiando tu viaje',
    navigateBody: 'Los avisos de cámaras están activados',
    driveTitle: 'Los avisos de cámaras están activados',
    driveBody: 'Sightroute te avisa al acercarte a una cámara',
  },
};
