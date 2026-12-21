import type { CameraType, Units } from '@sightroute/core';

import type { PuckStyle } from '../state/settings';
import { drivingEs } from './es/driving';
import { localize } from './localize';

/**
 * Strings for the driving extras: the vehicle marker, the speed limit sign, sharing an arrival
 * time and the trip summary. Kept apart from `en.ts` so parallel work doesn't conflict.
 */
export const drivingEn = {
  settings: {
    section: 'Driving',
    vehicle: 'Your vehicle on the map',
    vehicleHint: 'Shown while you drive a route or use Drive mode',
    puckNames: {
      dot: 'Dot',
      arrow: 'Arrow',
      car: 'Car',
      sports: 'Sports car',
      pickup: 'Pickup',
      motorbike: 'Motorbike',
    } satisfies Record<PuckStyle, string>,
    speedLimit: 'Speed limit sign',
    speedLimitHint:
      'Shows the posted limit next to your speed, where the limit is known. Without a route, it reads the limit from the offline speed limits on this phone; where they don’t have the road, it sends your last few positions through our relay to Geoapify to look it up. We store nothing.',
    offlineLimits: 'Offline speed limits',
    offlineLimitsHint: 'Speed limits saved on this phone, by state',
    warnOver: 'Warn when over the limit by',
    warnOverHint: 'Your speed turns red',
    warnOverOption: (value: number, units: Units) =>
      `${value} ${units === 'imperial' ? 'mph' : 'km/h'}`,
    chime: 'Chime when over the limit',
    chimeHint: 'One chime each time you go over',
  },

  packs: {
    title: 'Offline speed limits',
    intro:
      'Speed limits from OpenStreetMap, saved on this phone one state at a time. Without a route, the speed limit sign reads them first: at once, with no signal, and without sending your position anywhere. Where they don’t have the road, the live lookup fills in.',
    auto: 'Download automatically',
    autoHint:
      'The state you’re in, a state within about 20 miles, and states your route goes through',
    wifiOnly: 'Wi-Fi only',
    wifiOnlyHint:
      'Automatic downloads wait for Wi-Fi. A state you download here uses any connection.',
    onPhone: 'On this phone',
    none: 'No states downloaded yet.',
    storage: (size: string) => `Storage used: ${size}`,
    /** "4.1 MB · updated 2026-12-03" */
    installedDetail: (size: string, version: string) => `${size} · data from ${version}`,
    delete: 'Delete',
    deleteLabel: (name: string) => `Delete ${name}`,
    deleteHint: 'Removes its speed limits from this phone',
    download: 'Download a state',
    downloadSize: (size: string) => `Download ${size}`,
    downloadHint: 'Downloads its speed limits now, on any connection',
    status: {
      downloaded: 'Downloaded',
      update: 'Update',
      queued: 'Waiting',
      downloading: 'Downloading',
      failed: 'Failed, try again',
    },
    unavailable: 'The list of states can’t be reached right now.',
    retry: 'Try again',
    credit: 'Speed limits © OpenStreetMap contributors, under the Open Database License.',
    /** Byte sizes: "126 KB", "4.1 MB". */
    size: (bytes: number) =>
      bytes < 1_000_000
        ? `${Math.max(1, Math.round(bytes / 1000))} KB`
        : `${(bytes / 1_000_000).toFixed(1)} MB`,
  },

  speed: {
    unit: { imperial: 'mph', metric: 'km/h' } satisfies Record<Units, string>,
    signTop: 'SPEED',
    signBottom: 'LIMIT',
    /** VoiceOver: "Speed limit 35 mph. Your speed 41 mph, over the limit." */
    label: (limit: number | null, speed: number | null, unit: string, over: boolean) =>
      [
        limit !== null ? `Speed limit ${limit} ${unit}.` : null,
        speed !== null ? `Your speed ${speed} ${unit}${over ? ', over the limit' : ''}.` : null,
      ]
        .filter((part) => part !== null)
        .join(' '),
  },

  share: {
    button: 'Share arrival time',
    buttonHint: 'Opens the share sheet with a one-time message. No link, no live location.',
    /** "I'm on my way to Blue Bottle Coffee, arriving around 5:40 PM (Sightroute)" */
    message: (destination: string, arrival: string) =>
      `I'm on my way to ${destination}, arriving around ${arrival} (Sightroute)`,
  },

  summary: {
    arrivedTitle: 'You’ve arrived',
    endedTitle: 'Trip ended',
    driveEndedTitle: 'Drive ended',
    destination: (name: string) => name,
    stats: (duration: string, distance: string) => `${duration} · ${distance}`,
    /** Privacy trip: "9 plate readers were near the fastest route; you passed 0." */
    avoided: (baseline: number, passed: number, what: string) =>
      `${baseline} ${what} ${baseline === 1 ? 'was' : 'were'} near the fastest route; you passed ${passed}.`,
    passed: (count: number, what: string) => `You passed ${count} ${what}.`,
    /** Plural or singular camera names for the counts. */
    what: {
      alpr: ['plate reader', 'plate readers'],
      speed: ['speed camera', 'speed cameras'],
      red_light: ['red-light camera', 'red-light cameras'],
      cameras: ['camera', 'cameras'],
    } satisfies Record<CameraType | 'cameras', [string, string]>,
    done: 'Done',
    doneHint: 'Back to the map',
  },
};

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const drivingStrings = localize(drivingEn, drivingEs);
