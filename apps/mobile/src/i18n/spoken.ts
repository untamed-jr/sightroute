import { spokenDistance as spokenDistanceIn, type Units } from '@sightroute/core';

import { getLanguage } from './language';

/** Distance phrased for text-to-speech, in the language in use: "500 feet" or "500 pies". */
export function spokenDistance(meters: number, units: Units): string {
  return spokenDistanceIn(meters, units, getLanguage());
}
