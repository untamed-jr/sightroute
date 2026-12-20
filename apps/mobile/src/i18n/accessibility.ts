import { accessibilityEs } from './es/accessibility';
import { localize } from './localize';

/**
 * Strings for the accessibility options: extra-large guidance and shape-coded camera pins. Kept
 * apart from `en.ts` so parallel work doesn't conflict.
 */
export const accessibilityEn = {
  settings: {
    section: 'Accessibility',
    largeGuidance: 'Extra-large guidance text',
    largeGuidanceHint:
      'Makes the turn banner, camera alerts, speed and arrival time much bigger while you drive',
    shapedPins: 'Shape-coded camera pins',
    shapedPinsHint:
      'Each camera type gets its own outline as well as its color: plate readers square, speed cameras round, red-light cameras diamond',
    note: 'Text everywhere also follows your phone’s text size.',
  },
} as const;

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const accessibilityStrings = localize(accessibilityEn, accessibilityEs);
