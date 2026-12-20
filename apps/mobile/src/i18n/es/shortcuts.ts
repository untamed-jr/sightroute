import type { shortcutsEn } from '../shortcuts';
import type { Shape } from '../localize';

/**
 * `native` is the wording for the Swift App Intents (Siri phrases). iOS reads it from the app
 * target at build time, so the Spanish here is the proposed translation for
 * `AppShortcuts.strings` (docs/shortcuts-and-widgets.md), not something the app shows itself.
 */
export const shortcutsEs: Shape<typeof shortcutsEn> = {
  homeNotSet: {
    title: 'Todavía no has fijado Casa',
    body: 'Busca la dirección de tu casa, mantén presionado el resultado y elige “Fijar como Casa”.',
  },
  workNotSet: {
    title: 'Todavía no has fijado Trabajo',
    body: 'Busca la dirección de tu trabajo, mantén presionado el resultado y elige “Fijar como Trabajo”.',
  },
  tripRunning: {
    title: 'Ya hay un viaje en curso',
    body: 'Termínalo primero y luego pide la ruta otra vez.',
  },
  ok: 'OK',
  confirmDrive: {
    title: '¿Iniciar el modo Conducir?',
    body: 'El modo Conducir te avisa de las cámaras que tienes delante y usa tu ubicación hasta que lo termines.',
    start: 'Iniciar Conducir',
    cancel: 'Ahora no',
  },

  native: {
    privacyHome: {
      title: 'Ruta privada a casa',
      phrases: ['Ruta privada a casa con $APP', 'Llévame a casa por una ruta privada con $APP'],
    },
    privacyWork: {
      title: 'Ruta privada al trabajo',
      phrases: [
        'Ruta privada al trabajo con $APP',
        'Llévame al trabajo por una ruta privada con $APP',
      ],
    },
    drive: {
      title: 'Conducir',
      phrases: ['Conducir con $APP', 'Empezar a conducir con $APP'],
    },
    camerasNearby: {
      title: 'Mostrar cámaras cerca de mí',
      phrases: ['Mostrar cámaras cerca de mí con $APP', 'Mostrar cámaras cercanas con $APP'],
    },
  },
};
