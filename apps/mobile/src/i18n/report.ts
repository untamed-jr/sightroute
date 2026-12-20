import type { CameraType } from '@sightroute/core';

import type { FacingChoice } from '../report/osmNote';
import { reportEs } from './es/report';
import { localize } from './localize';

/** Strings for reporting cameras to OpenStreetMap and for "Where I parked". */
export const reportEn = {
  spot: {
    title: 'This spot',
    pinButton: 'Report a camera or save parking',
    pinHint: 'Opens options for the middle of the map',
    wherePin: 'A report or a parking spot goes at the pin on the map.',
    whereSplit: 'A report goes at the pin on the map. “I parked here” uses your location.',
    pinHintLongPress: 'You can also touch and hold the map',
    report: 'Report a camera here',
    reportHint: 'Posts a public note on OpenStreetMap',
    parked: 'I parked here',
    parkedHint: 'Saves this spot on your phone only',
    close: 'Close',
  },

  explainer: {
    title: 'Before you report',
    body: 'This posts a public, anonymous note on OpenStreetMap at this spot. OSM volunteers review it. Your note and its location are public; Sightroute doesn’t keep a copy.',
    ip: 'OpenStreetMap receives your phone’s IP address when the note is sent, as with any website.',
    continue: 'I understand, continue',
    cancel: 'Cancel',
  },

  form: {
    missingTitle: 'Report a missing camera',
    goneTitle: 'This camera is gone or wrong',
    goneIntro: (type: string) => `${type}. Tell OpenStreetMap volunteers what you saw.`,
    type: 'Camera type',
    facing: 'Which way does it face? (optional)',
    comment: 'Comment (optional)',
    commentPlaceholder: 'For example: on the pole by the gas station',
    commentHint: 'A short note for mapmakers. It will be public.',
    notice: 'Public and anonymous. Posted on OpenStreetMap.',
    send: 'Send to OpenStreetMap',
    sendHint: 'Creates a public note you can’t edit from here',
    sending: 'Sending…',
    cancel: 'Cancel',
  },

  types: {
    alpr: 'Plate reader',
    speed: 'Speed',
    red_light: 'Red-light',
  } satisfies Record<CameraType, string>,

  facing: {
    north: 'N',
    east: 'E',
    south: 'S',
    west: 'W',
    unsure: 'Not sure',
  } satisfies Record<FacingChoice, string>,
  facingLabel: {
    north: 'North',
    east: 'East',
    south: 'South',
    west: 'West',
    unsure: 'Not sure',
  } satisfies Record<FacingChoice, string>,

  done: {
    title: 'Thank you',
    body: 'Your note is on OpenStreetMap. Volunteers will review it.',
    link: 'View your note on OpenStreetMap',
    linkHint: 'Opens the note in your browser',
    close: 'Done',
  },

  /** "just now", "35 minutes ago", "3 hours ago", "2 days ago". */
  timeAgo: {
    justNow: 'just now',
    minutes: (n: number) => `${n} ${n === 1 ? 'minute' : 'minutes'} ago`,
    hours: (n: number) => `${n} ${n === 1 ? 'hour' : 'hours'} ago`,
    days: (n: number) => `${n} ${n === 1 ? 'day' : 'days'} ago`,
  },

  errors: {
    title: 'Couldn’t send the report',
    network: 'No connection to OpenStreetMap. Check your internet and try again.',
    rate_limited: 'OpenStreetMap is busy right now. Try again in a few minutes.',
    rejected: 'OpenStreetMap didn’t accept the note. Try again later.',
    server: 'OpenStreetMap had a problem. Try again in a few minutes.',
    bad_response:
      'The note may have been sent, but OpenStreetMap didn’t confirm it. Check before trying again.',
    limit: (minutes: number) =>
      `You’ve sent 5 reports in the last hour. This limit keeps OpenStreetMap tidy. Try again in ${minutes} ${
        minutes === 1 ? 'minute' : 'minutes'
      }.`,
    retry: 'Try again',
  },

  parking: {
    saveTitle: 'Where I parked',
    notePlaceholder: 'Level 3, row B (optional)',
    noteLabel: 'Note (optional)',
    save: 'Save this spot',
    saveHint: 'Saved on your phone only. It clears itself after 7 days.',
    saved: 'Parking spot saved',
    markerLabel: 'Parked car',
    /** The parking spot as a destination: its name, and its label (with the note, if any). */
    placeName: 'My parked car',
    placeLabel: (note?: string) => (note ? `My parked car, ${note}` : 'My parked car'),
    markerHint: 'Shows options for your parking spot',
    sheetTitle: 'Your parked car',
    savedAgo: (when: string) => `Saved ${when}`,
    route: 'Route to my car',
    routeHint: 'Opens the route preview',
    clear: 'Clear parking spot',
    clearHint: 'Removes it from your phone',
    close: 'Close',
    offerTitle: 'Save parking spot here?',
    offerBody: 'Remembered on your phone only, and cleared after 7 days.',
    offerYes: 'Save parking spot here',
    offerSaved: 'Parking spot saved',
  },
} as const;

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const reportStrings = localize(reportEn, reportEs);

/** "just now", "35 minutes ago", "3 hours ago", "2 days ago". */
export function timeAgo(savedAt: number, now: number): string {
  const t = reportStrings.timeAgo;
  const minutes = Math.max(0, Math.floor((now - savedAt) / 60_000));
  if (minutes < 1) return t.justNow;
  if (minutes < 60) return t.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t.hours(hours);
  return t.days(Math.floor(hours / 24));
}
