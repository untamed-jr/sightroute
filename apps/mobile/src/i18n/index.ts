import { en } from './en';
import { appEs } from './es/app';
import { localize } from './localize';

export type { Strings } from './en';

/**
 * The app's general strings, in the language in use: English, or Spanish when the phone or the
 * Settings choice says so (see `language.ts`). Import strings from here, never inline.
 */
export const strings = localize(en, appEs);
