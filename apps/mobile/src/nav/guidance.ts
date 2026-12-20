import { type Maneuver, type Route, type RouteProgress, type Units } from '@sightroute/core';

import { navStrings } from '../i18n/nav';
import { spokenDistance } from '../i18n/spoken';

/** At or above this speed (m/s, ~45 mph) the driver gets the long highway lead distances. */
export const HIGHWAY_SPEED_MPS = 20;
/** Distances before a maneuver at which it is announced, far to near, in meters. */
export const HIGHWAY_CUES_METERS = [2000, 500] as const;
export const TOWN_CUES_METERS = [400, 100] as const;

export interface GuidanceLine {
  text: string;
  /** Index of the maneuver the line is about; lets the queue drop it once that turn is made. */
  maneuverIndex: number;
}

export interface GuidanceAnnouncer {
  /** Call on every usable fix. Returns the line to speak now, if any. */
  next(
    route: Route,
    progress: RouteProgress,
    speedMps: number | undefined,
    units: Units,
  ): GuidanceLine | null;
  reset(): void;
}

function lowerFirst(text: string): string {
  return text.length > 0 ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

function withoutFinalStop(text: string): string {
  return text.replace(/[.\s]+$/u, '');
}

/**
 * Decides when to speak each maneuver.
 *
 * - The first call speaks the departure instruction.
 * - Each upcoming maneuver is announced at up to two distances, chosen by speed: about 2 km and
 *   500 m at highway speed, 400 m and 100 m in town. The far cue says the distance ("In half a
 *   mile, turn right onto Main Street."); the near cue is the instruction alone.
 * - Each cue is spoken once. If a maneuver first appears inside a cue distance (short blocks),
 *   only the nearest matching cue is spoken.
 * - An "arrive" maneuver gets only the far cue ("Your destination is…", or "Your stop is…" for an
 *   arrival before the last one); arrival itself is announced separately.
 */
export function createGuidanceAnnouncer(): GuidanceAnnouncer {
  let departed = false;
  let maneuver = -1;
  /** The smallest cue distance already spoken for `maneuver`. */
  let spokenAt = Number.POSITIVE_INFINITY;

  return {
    next(route, progress, speedMps, units) {
      const index = progress.maneuverIndex;
      const upcoming = index >= 0 ? route.maneuvers[index] : undefined;
      if (!upcoming) return null;

      if (!departed) {
        departed = true;
        const first = route.maneuvers[0];
        // Past the first stretch already (e.g. after a reroute): go straight to the cues.
        if (first && first !== upcoming && progress.distanceAlongMeters < 50) {
          const text = first.verbalPre ?? first.instruction;
          if (text) return { text, maneuverIndex: 0 };
        }
      }

      if (index !== maneuver) {
        maneuver = index;
        spokenAt = Number.POSITIVE_INFINITY;
      }

      const cues =
        speedMps !== undefined && speedMps >= HIGHWAY_SPEED_MPS
          ? HIGHWAY_CUES_METERS
          : TOWN_CUES_METERS;
      const distance = progress.distanceToManeuverMeters;
      // The nearest cue we are inside of.
      let cue: number | undefined;
      for (const c of cues) if (distance <= c) cue = c;
      if (cue === undefined || cue >= spokenAt) return null;
      spokenAt = cue;

      const instruction = upcoming.verbalPre ?? upcoming.instruction;
      if (!instruction) return null;
      const isNearCue = cue === cues[cues.length - 1];
      if (upcoming.type === 'arrive') {
        if (isNearCue) return null;
        // An arrival before the last one is a stop on the way.
        const ahead =
          index < route.maneuvers.length - 1 ? navStrings.stopAhead : navStrings.destinationAhead;
        return {
          text: ahead(spokenDistance(distance, units)),
          maneuverIndex: index,
        };
      }
      // Too close for a distance to be useful: just say it.
      if (isNearCue || distance < 40) return { text: instruction, maneuverIndex: index };
      return {
        text: `${navStrings.guidanceIn(
          spokenDistance(distance, units),
          lowerFirst(withoutFinalStop(instruction)),
        )}.`,
        maneuverIndex: index,
      };
    },
    reset() {
      departed = false;
      maneuver = -1;
      spokenAt = Number.POSITIVE_INFINITY;
    },
  };
}

/**
 * Maneuver `index` of `route` as the turn banner (and CarPlay, the turn list and the Live
 * Activity) shows it: an arrival before the last one is a stop on the way, titled with the stop's
 * name instead of the router's "Your destination is…".
 *
 * `tripStops` are all the trip's stops, reached or not. A route always runs through the stops
 * still ahead when it was planned and ends at the destination, so its arrivals are matched to
 * stops counting back from the destination: right after a stop is reached, and after a reroute,
 * each arrival still gets its own stop's name.
 */
export function bannerManeuver(
  route: Route,
  index: number,
  tripStops: readonly { name: string }[] = [],
): Maneuver | undefined {
  const maneuver = route.maneuvers[index];
  if (!maneuver || maneuver.type !== 'arrive' || index >= route.maneuvers.length - 1) {
    return maneuver;
  }
  let arrivalsAfter = 0;
  for (let k = index + 1; k < route.maneuvers.length; k++) {
    if (route.maneuvers[k]!.type === 'arrive') arrivalsAfter++;
  }
  const stop = tripStops[tripStops.length - arrivalsAfter];
  return { ...maneuver, instruction: navStrings.banner.arrivingAtStop(stop?.name) };
}
