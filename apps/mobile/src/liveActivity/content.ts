import {
  formatDistance,
  formatDuration,
  type CameraType,
  type Maneuver,
  type Units,
} from '@sightroute/core';

import type { LiveActivityState, LiveActivityText } from '../../modules/live-activity';
import type { ActiveAlert } from '../alerts/useCameraAlerts';
import { maneuverSymbol } from '../carplay/maneuvers';
import { liveActivityStrings } from '../i18n/liveActivity';
import { navStrings } from '../i18n/nav';
import type { NavSnapshot } from '../nav/navigationSession';
import { bannerManeuver } from '../nav/guidance';

/** SF Symbols for the camera warning. */
const CAMERA_SYMBOLS: Record<CameraType, string> = {
  alpr: 'camera.viewfinder',
  speed: 'speedometer',
  red_light: 'video.fill',
};

const SYMBOLS = {
  starting: 'location.fill',
  rerouting: 'arrow.triangle.2.circlepath',
  drive: 'car.fill',
  arrived: 'mappin.circle.fill',
};

/** The part of the trip the activity is drawn from. */
export type TripForActivity = Pick<
  NavSnapshot,
  'mode' | 'status' | 'route' | 'progress' | 'rerouting'
> & {
  /** The trip's stops, so an arrival at one is shown as that stop (see `bannerManeuver`). */
  tripStops?: readonly { name: string }[];
};

/** The fixed captions, in the language in use when the activity starts (not at import). */
export function liveActivityText(): LiveActivityText {
  return {
    arrivalLabel: navStrings.tripBar.arrival,
    staleText: liveActivityStrings.stale,
  };
}

/**
 * The instruction as short as it can be said: there is room for two lines at most. Uses the
 * street when the maneuver only continues along it.
 */
function shortInstruction(maneuver: Maneuver): string {
  const text = maneuver.instruction.trim().replace(/\.$/u, '');
  if (text) return text;
  const street = maneuver.streetNames[0]?.trim();
  return street ? navStrings.banner.continueOn(street) : '';
}

/** The arrival time on a whole minute, so it changes once a minute and not with every fix. */
function arrivalEpochSeconds(nowMs: number, remainingSeconds: number): number {
  const seconds = Number.isFinite(remainingSeconds) && remainingSeconds > 0 ? remainingSeconds : 0;
  return Math.round((nowMs / 1000 + seconds) / 60) * 60;
}

function cameraWarning(
  alert: ActiveAlert | null,
  units: Units,
): Pick<LiveActivityState, 'cameraSymbol' | 'cameraText' | 'cameraDistance'> {
  if (!alert) return {};
  const distance = formatDistance(alert.distanceMeters, units);
  return {
    cameraSymbol: CAMERA_SYMBOLS[alert.camera.type],
    cameraText: liveActivityStrings.cameraIn(
      liveActivityStrings.cameraNames[alert.camera.type],
      distance,
    ),
    cameraDistance: distance,
  };
}

/**
 * What the Live Activity shows for this moment of the trip: the next maneuver with its distance,
 * the arrival time and time left, and the camera being warned about. All distances are the
 * rounded ones the trip screen prints, so the content only changes when a driver would see it
 * change.
 */
export function liveActivityStateFor(
  trip: TripForActivity,
  alert: ActiveAlert | null,
  units: Units,
  nowMs: number,
): LiveActivityState {
  const camera = cameraWarning(alert, units);

  if (trip.status === 'arrived') {
    return { symbol: SYMBOLS.arrived, instruction: navStrings.arrived.title };
  }
  if (trip.mode === 'drive') {
    return {
      symbol: SYMBOLS.drive,
      instruction: trip.status === 'starting' ? navStrings.banner.starting : navStrings.drive.title,
      ...camera,
    };
  }

  const { route, progress } = trip;
  const maneuver =
    route && progress && progress.maneuverIndex >= 0
      ? bannerManeuver(route, progress.maneuverIndex, trip.tripStops)
      : undefined;
  if (!route || !progress) {
    return { symbol: SYMBOLS.starting, instruction: navStrings.banner.starting, ...camera };
  }

  const eta = {
    arrivalEpochSeconds: arrivalEpochSeconds(nowMs, progress.remainingSeconds),
    remaining: formatDuration(progress.remainingSeconds),
  };
  if (trip.rerouting) {
    return {
      symbol: SYMBOLS.rerouting,
      instruction: navStrings.status.rerouting,
      ...eta,
      ...camera,
    };
  }
  if (!maneuver) {
    return { symbol: SYMBOLS.starting, instruction: route.summary, ...eta, ...camera };
  }
  return {
    symbol: maneuverSymbol(maneuver.type),
    instruction: shortInstruction(maneuver),
    distance: formatDistance(progress.distanceToManeuverMeters, units),
    ...eta,
    ...camera,
  };
}
