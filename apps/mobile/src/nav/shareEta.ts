import type { Place } from '@sightroute/core';
import { Share } from 'react-native';

import { drivingStrings } from '../i18n/driving';
import { formatArrivalTime } from './TripBar';

/** Coordinates are only used for a place with no name, at about 10 m. */
const COORD_DECIMALS = 4;

/** How the destination is named in the message: its name, its label, or (only then) a point. */
export function destinationText(
  destination: Pick<Place, 'name' | 'label' | 'lat' | 'lon'>,
): string {
  const name = destination.name.trim();
  if (name) return name;
  const label = destination.label.trim();
  if (label) return label;
  return `${destination.lat.toFixed(COORD_DECIMALS)}, ${destination.lon.toFixed(COORD_DECIMALS)}`;
}

/**
 * The one-time text for "Share arrival time": "I'm on my way to <destination>, arriving around
 * 5:40 PM (Sightroute)". No link and nothing live: once sent, it never updates or reveals more.
 */
export function etaShareMessage(
  destination: Pick<Place, 'name' | 'label' | 'lat' | 'lon'>,
  nowMs: number,
  remainingSeconds: number,
): string {
  return drivingStrings.share.message(
    destinationText(destination),
    formatArrivalTime(nowMs, remainingSeconds),
  );
}

/** Opens the system share sheet with the message. Nothing is sent unless the user picks a target. */
export function shareEta(
  destination: Pick<Place, 'name' | 'label' | 'lat' | 'lon'>,
  remainingSeconds: number,
  nowMs: number = Date.now(),
): void {
  Share.share({ message: etaShareMessage(destination, nowMs, remainingSeconds) }).catch(
    () => undefined,
  );
}
