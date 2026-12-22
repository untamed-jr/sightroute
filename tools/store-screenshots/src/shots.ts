/**
 * The App Store shot list, in store order (store/screenshots.md). `scene` is the app's screenshot
 * scene (apps/mobile/src/screenshot/scenes.ts) that sets the screen up; a test checks the two
 * lists match. Captions are short enough to read at thumbnail size, and name no prices, no other
 * brands, nothing about tickets or police.
 */
export interface Shot {
  scene: string;
  caption: { en: string; es: string };
}

export const SHOTS: readonly Shot[] = [
  {
    scene: 'map',
    caption: { en: 'Know where mapped cameras are', es: 'Sabe dónde hay cámaras mapeadas' },
  },
  {
    scene: 'camera',
    caption: {
      en: 'Camera details from open map data',
      es: 'Detalles de cada cámara, de datos abiertos',
    },
  },
  {
    scene: 'search',
    caption: { en: 'Find any place or business', es: 'Encuentra cualquier lugar o negocio' },
  },
  {
    scene: 'route',
    caption: {
      en: 'Privacy routes with fewer plate readers',
      es: 'Rutas privadas con menos lectores de placas',
    },
  },
  {
    scene: 'navigate',
    caption: { en: 'Clear turn-by-turn guidance', es: 'Indicaciones claras, vuelta por vuelta' },
  },
  {
    scene: 'drive',
    caption: {
      en: 'Alerts and speed limits, even without a route',
      es: 'Avisos y límites de velocidad, aun sin ruta',
    },
  },
  {
    scene: 'heatmap',
    caption: { en: 'See where cameras cluster', es: 'Ve dónde se concentran las cámaras' },
  },
  {
    scene: 'privacy',
    caption: {
      en: 'No account. No ads. No tracking.',
      es: 'Sin cuenta. Sin anuncios. Sin rastreo.',
    },
  },
];

export type Language = 'en' | 'es';
export const LANGUAGES: readonly Language[] = ['en', 'es'];

/** The App Store screenshot sets made, by the folder name the workflow uses. */
export const DISPLAY_SIZES = {
  /** Dynamic Island, large display ("6.9-inch"): iPhone 18 Pro Max. */
  '6.9': { width: 1320, height: 2868 },
  /** Dynamic Island, medium display ("6.3-inch"): iPhone 18 Pro. Required by Apple. */
  '6.3': { width: 1206, height: 2622 },
  /** iPhone Duo, inner display. A landscape screenshot is framed 2853 × 2007 instead. */
  'duo-inner': { width: 2007, height: 2853 },
  /** iPhone Duo, outer display. */
  'duo-outer': { width: 1398, height: 2034 },
} as const;
export type DisplaySize = keyof typeof DISPLAY_SIZES;

/** `01-map.png`: the order number keeps the files in store order. */
export function shotFileName(index: number, scene: string): string {
  return `${String(index + 1).padStart(2, '0')}-${scene}.png`;
}
