import type { Shape } from '../localize';
import type { en } from '../en';

/**
 * Spanish for `en.ts` (US Spanish, "tú"). Same keys as the English object, checked by the type.
 * "Sightroute", "OpenStreetMap" and the other proper names stay as they are; "Privacy route" is
 * "Ruta privada" everywhere.
 */
export const appEs: Shape<typeof en> = {
  appName: 'Sightroute',

  common: {
    back: 'Atrás',
    close: 'Cerrar',
    cancel: 'Cancelar',
    opensInBrowser: 'Se abre en tu navegador',
  },

  cameraTypes: {
    alpr: 'Lectores de placas',
    speed: 'Cámaras de velocidad',
    red_light: 'Cámaras de semáforo en rojo',
  },

  onboarding: {
    cards: [
      {
        title: 'Ve las cámaras en tu camino.',
        body: 'Lectores de placas, cámaras de velocidad y cámaras de semáforo en rojo de OpenStreetMap, en un mapa claro y tranquilo.',
      },
      {
        title: 'Rodéalas, o solo recibe avisos.',
        body: 'Elige una Ruta privada que rodea los lectores de placas, o conduce como siempre y escucha un aviso al acercarte a una cámara.',
      },
      {
        title: 'Gratis. Sin cuenta. Tus lugares guardados se quedan en tu teléfono.',
        body: 'Sin anuncios, sin rastreo, nada se vende. Los puntos de la ruta y el texto de búsqueda pasan por nuestro relé a sus proveedores para darte resultados. No los guardamos de forma permanente ni los vendemos.',
      },
    ],
    next: 'Siguiente',
    skip: 'Omitir introducción',
    skipHint: 'Va al paso de ubicación',
    step: (current: number, total: number) => `Paso ${current} de ${total}`,
    location: {
      title: 'Mira las cámaras cerca de ti',
      body: 'Sightroute usa tu ubicación mientras usas la app, para mostrarte las cámaras a tu alrededor y avisarte cuando te acerques.',
      privacy:
        'Los avisos se calculan en tu teléfono. Tu ubicación nunca se envía a ningún lado para ellos, y nunca se guarda.',
      continue: 'Continuar',
      continueHint: 'Pide acceso a la ubicación mientras usas la app',
      deniedTitle: 'La ubicación está desactivada',
      deniedBody:
        'No hay problema. El mapa, la búsqueda y la planificación de rutas siguen funcionando. Puedes activar la ubicación cuando quieras en los Ajustes de tu teléfono.',
      done: 'Ir al mapa',
    },
  },

  settings: {
    title: 'Ajustes',
    sections: {
      alerts: 'Avisos',
      cameraTypes: 'Avisarme sobre',
      privacyRoute: 'Ruta privada',
      routeOptions: 'Opciones de ruta',
      display: 'Mapa y pantalla',
      cameraData: 'Datos de cámaras',
      yourData: 'Tus datos',
      about: 'Acerca de',
    },
    autoDriveAlerts: 'Avisos automáticos al conducir',
    autoDriveAlertsHint:
      'Con el mapa abierto, los avisos de cámaras y el límite de velocidad empiezan al conducir y se detienen al estacionar',
    alertSound: 'Sonido',
    alertSoundHint: 'Un tono suave al acercarte a una cámara',
    alertVoice: 'Voz',
    alertVoiceHint: 'Dice el tipo de cámara y la distancia',
    testVoice: 'Probar la voz',
    testVoiceHint:
      'Dice una frase igual que las indicaciones. Pruébala con el auto estacionado y CarPlay conectado.',
    testVoicePlaying: 'Hablando…',
    testVoiceDone: {
      carplay: 'Sonó por CarPlay. ¿No la oíste? Sube el volumen del auto mientras habla.',
      bluetooth: 'Sonó por Bluetooth.',
      phone: 'Sonó en el altavoz del iPhone.',
      other: 'Ya sonó. ¿No la oíste? Sube el volumen mientras habla.',
    },
    testVoiceCall: 'No sonó: las indicaciones no hablan durante las llamadas.',
    testVoiceFailed:
      'No terminó de sonar. Puede que otra app o Siri esté usando el sonido. Inténtalo de nuevo.',
    alertHaptics: 'Vibración',
    alertDistance: 'Distancia del aviso',
    alertDistanceHint: 'Más lejos en vías más rápidas',
    alertDistanceOptions: {
      imperial: { 300: '1,000 pies', 500: '0.3 mi', 800: '0.5 mi' },
      metric: { 300: '300 m', 500: '500 m', 800: '800 m' },
    },
    privacyRouteDefault: 'Usar la Ruta privada por defecto',
    privacyRouteDefaultHint:
      'Una ruta sin cámaras lectoras de placas, cuando hay una lo bastante cerca',
    avoidEnforcement: 'Evitar también cámaras de velocidad y de semáforo',
    avoidEnforcementHint:
      'Las cámaras de velocidad y de semáforo siempre avisan, sin importar este ajuste.',
    avoidTolls: 'Evitar peajes',
    avoidHighways: 'Evitar autopistas',
    avoidFerries: 'Evitar transbordadores',
    routeOptionsNote:
      'Se aplica a todas las rutas, incluidas la Ruta privada y los recálculos. Si no hay otro camino, la ruta igual los usa.',
    units: 'Unidades',
    unitOptions: { imperial: 'Millas', metric: 'Kilómetros' },
    theme: 'Tema del mapa',
    themeOptions: {
      system: 'Sistema',
      light: 'Claro',
      dark: 'Oscuro',
    },
    language: 'Idioma',
    languageHint: 'Sistema usa el idioma de tu teléfono. La app vuelve al mapa cuando lo cambias.',
    languageOptions: {
      system: 'Sistema',
      en: 'English',
      es: 'Español',
    },
    keepAwake: 'Mantener la pantalla encendida al conducir',
    clearPlaces: 'Borrar búsquedas recientes y favoritos',
    clearPlacesHint: 'Quita de este teléfono las búsquedas recientes, Casa y Trabajo',
    clearPlacesConfirmTitle: '¿Borrar búsquedas recientes y favoritos?',
    clearPlacesConfirmBody: 'Esto quita de este teléfono tus búsquedas recientes, Casa y Trabajo.',
    clearPlacesConfirm: 'Borrar',
    resetSettings: 'Restablecer ajustes',
    resetSettingsHint: 'Devuelve cada ajuste a su valor por defecto',
    resetSettingsConfirmTitle: '¿Restablecer todos los ajustes?',
    resetSettingsConfirmBody:
      'Los avisos, la Ruta privada y los ajustes de pantalla vuelven a sus valores por defecto.',
    resetSettingsConfirm: 'Restablecer',
    dataStaysHere: 'Todo lo de aquí se guarda solo en este teléfono.',
    about: 'Acerca de Sightroute',
  },

  cameraData: {
    title: 'Datos de cámaras',
    source: 'De OpenStreetMap',
    refresh: 'Actualizar',
    refreshHint: 'Busca datos de cámaras más recientes',
    loading: 'Buscando actualizaciones…',
    error: 'No se pudo actualizar. Se usan los datos de cámaras que ya tienes en el teléfono.',
    bundled: 'Se usan los datos de cámaras incluidos en la app',
    updatedToday: 'Actualizado hoy',
    updatedYesterday: 'Actualizado ayer',
    updatedDaysAgo: (days: number) => `Actualizado hace ${days} días`,
    count: (count: number) =>
      `${count.toLocaleString('es-US')} ${count === 1 ? 'cámara' : 'cámaras'}`,
  },

  about: {
    title: 'Acerca de',
    tagline: 'Gratis para siempre. Sin anuncios, sin rastreo, sin cuentas.',
    version: (version: string) => `Versión ${version}`,
    noCatch:
      'Sightroute es gratis, sin trucos. No hay que crear una cuenta, nada se vende y tus lugares y búsquedas guardados se quedan en tu teléfono. Para trazar una ruta o buscar, los puntos de la ruta y el texto de búsqueda pasan por nuestro relé a sus proveedores. No los guardamos de forma permanente ni los vendemos.',
    sections: {
      openSource: 'Código abierto',
      data: 'Datos del mapa y de las cámaras',
      links: 'Enlaces',
    },
    license: 'Sightroute es de código abierto bajo la licencia Apache 2.0. Creado por untamed-jr.',
    sourceCode: 'Código fuente',
    // The credit line OpenStreetMap asks for, as written: kept in English.
    osmAttribution: '© OpenStreetMap contributors',
    osmBody:
      'Las ubicaciones de las cámaras, los límites de velocidad sin conexión y los datos del mapa vienen de OpenStreetMap y están disponibles bajo la Open Database License (ODbL).',
    osmCopyright: 'Derechos de autor y licencia de OpenStreetMap',
    tiles: 'Mapas de OpenFreeMap',
    routing: 'Rutas y búsqueda: con tecnología de Geoapify, usando datos de OpenStreetMap',
    // Geoapify's free plan asks for this wording: kept in English.
    geoapify: 'Powered by Geoapify',
    backups:
      'Cuando Geoapify está ocupado: búsqueda de LocationIQ y rutas de openrouteservice (HeiGIT), usando datos de OpenStreetMap',
    // LocationIQ's free plan asks for this link-back, as written: kept in English.
    locationiq: 'Search by LocationIQ.com',
    // The credit openrouteservice asks for, as written: kept in English.
    openrouteservice: '© openrouteservice by HeiGIT | Data from OpenStreetMap',
    businesses:
      'Búsqueda de negocios: lugares de los datos abiertos de Overture Maps Foundation (CDLA-Permissive-2.0, con datos de Meta, Microsoft, Foursquare y otros), guardados por Sightroute.',
    overture: 'Overture Maps Foundation',
    privacyPolicy: 'Política de privacidad',
    website: 'Sitio web',
    websiteHint: 'El sitio web de Sightroute, con soporte y formas de ayudar',
  },
};
