import {
  displayDistance,
  type CameraIndex,
  type CameraType,
  type LatLng,
  type Place,
  type PlannedRoutes,
  type ScoredRoute,
  type Units,
} from '@sightroute/core';

import type {
  CarPlayList,
  CarPlayListItem,
  CarPlayRouteChoice,
  CarPlayTrip,
} from '../../modules/carplay';
import { routeCardCopy } from '../components/RouteCard';
import { carplayStrings } from '../i18n/carplay';
import { summarizeRouteCameras } from '../routing/cameraSummary';
import type { PlacesData } from '../state/places';

const t = carplayStrings;

function compact(parts: (string | undefined)[]): string[] {
  return parts.filter((p): p is string => typeof p === 'string' && p.length > 0);
}

/**
 * One route of a plan as a CarPlay route choice, in the words of the phone's route card:
 * - its name: "Privacy route", "Fastest", or the roads it takes;
 * - what it means for cameras: "Avoids 3 of 4 cameras · +2 min", or how many it passes;
 * - when it arrives.
 *
 * `index` null (no camera data) makes no camera claims, and a plan that could not finish says so
 * instead of claiming what can't be avoided; both rules live in `routeCardCopy`.
 */
export function routeChoiceFor(
  route: ScoredRoute,
  plan: PlannedRoutes,
  index: CameraIndex | null,
  alertTypes: readonly CameraType[],
  units: Units,
  now: Date,
): CarPlayRouteChoice {
  const cameras = index ? summarizeRouteCameras(route, index, alertTypes) : null;
  const copy = routeCardCopy(route, plan, cameras, units, now);
  const roads = route.summary.trim();
  const name =
    copy.privacyBadge ?? copy.fastestBadge ?? (roads ? t.preview.via(roads) : t.preview.route);
  const detail = copy.degraded?.title ?? copy.avoids ?? copy.unavoidable;
  return {
    id: route.id,
    distance: displayDistance(route.distanceMeters, units),
    timeSeconds: Math.round(route.durationSeconds),
    summaryVariants: compact([name]),
    additionalInformationVariants: compact([
      detail ? `${detail} · ${copy.cameras}` : undefined,
      detail,
      copy.cameras,
    ]),
    selectionSummaryVariants: compact([`${copy.cameras} · ${copy.arrive}`, copy.cameras]),
  };
}

/**
 * The trip preview for a plan: every route the planner returned, the recommended one first (it
 * is the one CarPlay selects).
 */
export function tripPreviewFor(input: {
  id: string;
  plan: PlannedRoutes;
  destination: Place;
  origin?: LatLng;
  index: CameraIndex | null;
  alertTypes: readonly CameraType[];
  units: Units;
  now: Date;
}): CarPlayTrip {
  const { plan, destination } = input;
  const ordered = [...plan.routes].sort(
    (a, b) => Number(b.id === plan.recommendedId) - Number(a.id === plan.recommendedId),
  );
  return {
    id: input.id,
    destinationName: destination.name,
    destination: { lat: destination.lat, lon: destination.lon },
    origin: input.origin,
    choices: ordered.map((route) =>
      routeChoiceFor(route, plan, input.index, input.alertTypes, input.units, input.now),
    ),
    startTitle: t.buttons.go,
  };
}

/** A place as a row of a CarPlay list or of the search results. */
export function placeItem(place: Place, id: string, systemImage?: string): CarPlayListItem {
  const subtitle = place.label !== place.name ? place.label : undefined;
  return { id, title: place.name, subtitle, systemImage };
}

export const PLACES_LIST_ID = 'places';
export const RESULTS_LIST_ID = 'results';
/** CarPlay limits list length while driving; the newest recents matter most. */
export const MAX_LIST_RECENTS = 10;

/**
 * Home, Work and recent searches as a CarPlay list, and the place behind each row id. The same
 * places the phone's search screen offers, from the same on-device store.
 */
export function placesList(places: PlacesData): { list: CarPlayList; byId: Map<string, Place> } {
  const byId = new Map<string, Place>();
  const saved: CarPlayListItem[] = [];
  if (places.home) {
    byId.set('home', places.home);
    saved.push({ ...placeItem(places.home, 'home', 'house.fill'), subtitle: places.home.label });
  }
  if (places.work) {
    byId.set('work', places.work);
    saved.push({
      ...placeItem(places.work, 'work', 'briefcase.fill'),
      subtitle: places.work.label,
    });
  }
  const recents = places.recents.slice(0, MAX_LIST_RECENTS).map((place, i) => {
    const id = `recent:${i}`;
    byId.set(id, place);
    return placeItem(place, id, 'clock');
  });
  const sections = [
    ...(saved.length > 0 ? [{ header: t.places.saved, items: saved }] : []),
    ...(recents.length > 0 ? [{ header: t.places.recent, items: recents }] : []),
  ];
  return {
    list: {
      id: PLACES_LIST_ID,
      title: t.places.title,
      sections,
      emptyTitle: t.places.emptyTitle,
      emptySubtitle: t.places.emptySubtitle,
    },
    byId,
  };
}
