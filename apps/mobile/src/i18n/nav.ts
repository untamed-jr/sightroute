import type { CameraType } from '@sightroute/core';
import { navEs } from './es/nav';
import { localize } from './localize';

/**
 * Strings for navigation, Drive mode and camera alerts (Task 11). Kept apart from `en.ts` so
 * parallel work doesn't conflict. Spanish is in `es/nav.ts`.
 */
export const navEn = {
  /** Singular camera names, as shown on the alert card and spoken. */
  cameraNames: {
    alpr: 'License plate camera',
    speed: 'Speed camera',
    red_light: 'Red light camera',
  } satisfies Record<CameraType, string>,

  /** Spoken (and announced to screen readers) when a camera comes up. */
  cameraAhead: (cameraName: string, distance: string) => `${cameraName} ahead, ${distance}`,
  /** Spoken guidance ahead of a turn: "In half a mile, turn right onto Main Street." */
  guidanceIn: (distance: string, instruction: string) => `In ${distance}, ${instruction}`,
  /** Spoken ahead of the end of the trip: "Your destination is a quarter mile ahead." */
  destinationAhead: (distance: string) => `Your destination is ${distance} ahead.`,
  arrivedSpoken: 'You have arrived.',
  /** Settings → Test voice. */
  voiceTestSpoken: 'This is how Sightroute sounds. Turn-by-turn directions use this voice.',
  /** Spoken at a stop on the way; guidance to the next stop or the destination follows. */
  stopReachedSpoken: 'You have reached your stop.',
  /** Spoken ahead of a stop: "Your stop is a quarter mile ahead." */
  stopAhead: (distance: string) => `Your stop is ${distance} ahead.`,
  /** Under the turn banner while a stop is ahead. */
  nextStop: (name: string) => `Next stop: ${name}`,

  alertCard: {
    ahead: 'ahead',
    dismissLabel: 'Dismiss camera alert',
    dismissHint: 'Hides this alert. You are still warned about the next camera.',
  },

  banner: {
    then: 'Then',
    arriving: 'Arriving',
    /** The banner's title for the arrival at a stop before the destination. */
    arrivingAtStop: (name?: string) => (name ? `Stop: ${name}` : 'Your stop'),
    starting: 'Finding your location…',
    continueOn: (street: string) => `Continue on ${street}`,
    accessibility: (distance: string, instruction: string) => `In ${distance}, ${instruction}`,
  },

  tripBar: {
    arrival: 'Arrival',
    timeLeft: 'Time left',
    distanceLeft: 'Distance',
    end: 'End',
    endTripLabel: 'End trip',
    endDriveLabel: 'End Drive mode',
    endHint: 'Stops guidance and location updates',
  },

  endConfirm: {
    title: 'End this trip?',
    driveTitle: 'End Drive mode?',
    body: 'Guidance, camera alerts and location updates stop.',
    confirm: 'End trip',
    driveConfirm: 'End Drive',
    cancel: 'Keep going',
  },

  controls: {
    mute: 'Mute voice and sounds',
    unmute: 'Unmute voice and sounds',
    recenter: 'Recenter map',
  },

  status: {
    /** Shown for a while after reaching a stop; guidance has moved on to the next leg. */
    stopReached: (stop: string, next: string) => `Arrived at ${stop} · on to ${next}`,
    rerouting: 'Rerouting…',
    rerouteUnavailable: 'Offline — rerouting unavailable',
    rerouteDegraded: 'Couldn’t finish the Privacy route — using the best route found',
    camerasLoading: 'Camera data is still loading',
    camerasUnavailable: 'Camera data unavailable — alerts are off',
    weakGps: 'Waiting for a clearer GPS signal',
  },

  drive: {
    title: 'Drive mode',
    subtitle: 'Camera alerts are on',
    /** Started on its own because the phone is moving at driving speed. */
    autoSubtitle: 'On because you’re driving. Ends on its own once you park.',
    speedUnit: { imperial: 'mph', metric: 'km/h' },
    speedLabel: (speed: string, unit: string) => `Speed ${speed} ${unit}`,
    nextCamera: 'Next camera',
    noCameraAhead: 'No cameras ahead nearby',
    cameraIn: (cameraName: string, distance: string) => `${cameraName} in ${distance}`,
  },

  turnList: {
    title: 'Upcoming turns',
    empty: 'No more turns',
  },

  arrived: {
    title: 'You’ve arrived',
    body: (place: string) => place,
    done: 'Done',
  },

  errors: {
    noRouteTitle: 'No route selected',
    noRouteBody: 'Pick a destination and a route first.',
    permissionTitle: 'Location is off',
    permissionBody:
      'Sightroute needs your location while you use the app to guide you and warn you about cameras. Your location stays on your phone for alerts.',
    locationTitle: 'Can’t get your location',
    locationBody: 'Check that Location Services are on, then try again.',
    back: 'Back to map',
    openSettings: 'Open Settings',
  },

  /** Android foreground-service notification shown while a trip is active. */
  notification: {
    navigateTitle: 'Sightroute is guiding your trip',
    navigateBody: 'Camera alerts are on',
    driveTitle: 'Camera alerts are on',
    driveBody: 'Sightroute warns you as you approach a camera',
  },
} as const;

/** The strings in the language in use (see `localize`). Import this, never the per-language objects. */
export const navStrings = localize(navEn, navEs);
