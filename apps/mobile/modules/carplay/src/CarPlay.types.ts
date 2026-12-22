import type { DisplayDistance, LatLng } from '@sightroute/core';

export type CarPlayColorScheme = 'light' | 'dark';

export interface CarPlayInsets {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** The map view's size and the part of it CarPlay's own panels and buttons cover, in points. */
export interface CarPlayLayout {
  size: { width: number; height: number };
  safeArea: CarPlayInsets;
  /**
   * The part nothing of CarPlay's covers: also clear of the map buttons. Missing until CarPlay
   * has laid them out.
   */
  clearArea?: CarPlayInsets;
}

export interface CarPlayState extends CarPlayLayout {
  connected: boolean;
  /** Light or dark, as the car asks for map content. It follows the car, not the phone. */
  colorScheme: CarPlayColorScheme;
}

export interface CarPlayBarButton {
  id: string;
  title: string;
}

export interface CarPlayMapButton {
  id: string;
  /** An SF Symbol name. */
  systemImage: string;
}

export interface CarPlayMapConfig {
  /** At most two. */
  leadingButtons: CarPlayBarButton[];
  /** At most two. */
  trailingButtons: CarPlayBarButton[];
  /** At most four. */
  mapButtons: CarPlayMapButton[];
}

export interface CarPlayListItem {
  id: string;
  title: string;
  subtitle?: string;
  /** An SF Symbol name. */
  systemImage?: string;
}

export interface CarPlayList {
  id: string;
  title: string;
  sections: { header?: string; items: CarPlayListItem[] }[];
  emptyTitle?: string;
  emptySubtitle?: string;
}

export interface CarPlayEstimates {
  distance: DisplayDistance;
  timeSeconds: number;
}

/** One way to drive a trip. Each `…Variants` list goes from longest to shortest. */
export interface CarPlayRouteChoice extends CarPlayEstimates {
  id: string;
  summaryVariants: string[];
  additionalInformationVariants: string[];
  selectionSummaryVariants: string[];
}

export interface CarPlayTrip {
  id: string;
  destinationName: string;
  destination: LatLng;
  origin?: LatLng;
  choices: CarPlayRouteChoice[];
  /** Title of the button that starts guidance. */
  startTitle?: string;
}

export interface CarPlayManeuver extends CarPlayEstimates {
  /** Stable for as long as this maneuver is the same turn on the same route. */
  key: string;
  instructionVariants: string[];
  /** An SF Symbol name. */
  symbol: string;
}

export interface CarPlayGuidance {
  /** Nearest first. The first one's estimates count down. */
  maneuvers: CarPlayManeuver[];
  trip: CarPlayEstimates;
}

export interface CarPlayNavigationAlert {
  id: string;
  titleVariants: string[];
  subtitleVariants: string[];
  /** An SF Symbol name. */
  systemImage?: string;
  actionTitle: string;
  /** How long it stays up; CarPlay's minimum is 5 seconds. */
  durationSeconds: number;
}

export interface CarPlayAlert {
  id: string;
  titleVariants: string[];
  /** At most two. */
  actions: { id: string; title: string; style?: 'default' | 'cancel' | 'destructive' }[];
}

export type CarPlayEvents = {
  onConnect(state: CarPlayState): void;
  onDisconnect(event: Record<string, never>): void;
  onLayout(layout: CarPlayLayout): void;
  onAppearance(event: { colorScheme: CarPlayColorScheme }): void;
  onBarButton(event: { id: string }): void;
  onMapButton(event: { id: string }): void;
  onPanning(event: { active: boolean }): void;
  /** `step`: a pan button, dx and dy are -1, 0 or 1. `drag`: a touch drag, in points. */
  onPan(event: { kind: 'step' | 'drag'; dx: number; dy: number }): void;
  onSearchText(event: { text: string; requestId: number }): void;
  onSearchSelect(event: { id: string }): void;
  onSearchSubmit(event: Record<string, never>): void;
  onListSelect(event: { listId: string; itemId: string }): void;
  onRouteChoiceSelected(event: { tripId: string; choiceId: string }): void;
  onTripStart(event: { tripId: string; choiceId: string }): void;
  /** The system ended guidance (for example, the car's own navigation took over). */
  onNavigationCancelled(event: Record<string, never>): void;
  onNavigationAlertDismissed(event: { id: string; reason: 'timeout' | 'user' | 'system' }): void;
  onAlertAction(event: { alertId: string; actionId: string }): void;
  /** One frame of the car's display, while `setFrameClock(true)` is on and the map can be seen. */
  onFrame(event: Record<string, never>): void;
};

export type CarPlayEventName = keyof CarPlayEvents;

/** The commands the CarPlay display understands. Every one is a no-op while disconnected. */
export interface CarPlayCommands {
  getState(): Promise<CarPlayState>;
  configureMap(config: CarPlayMapConfig): Promise<void>;
  setPanning(enabled: boolean): Promise<void>;
  /** The guidance panel's background, as `#RRGGBB`. CarPlay picks a text color to match. */
  setGuidanceColor(hex: string): Promise<void>;
  /** Starts or stops `onFrame`. */
  setFrameClock(enabled: boolean): Promise<void>;
  showSearch(): Promise<void>;
  /** Answers the `onSearchText` event that carried `requestId`. */
  setSearchResults(requestId: number, items: CarPlayListItem[]): Promise<void>;
  /** Pushes a list, or updates the one on top when it has the same id. */
  showList(list: CarPlayList): Promise<void>;
  popToRoot(): Promise<void>;
  showTripPreviews(trip: CarPlayTrip): Promise<void>;
  hideTripPreviews(): Promise<void>;
  startNavigation(trip: CarPlayTrip): Promise<void>;
  updateGuidance(guidance: CarPlayGuidance): Promise<void>;
  /** Shows a notice in place of the next maneuver until guidance is updated again. */
  pauseNavigation(reason: 'rerouting' | 'loading', description: string | null): Promise<void>;
  finishNavigation(arrived: boolean): Promise<void>;
  presentNavigationAlert(alert: CarPlayNavigationAlert): Promise<void>;
  dismissNavigationAlert(): Promise<void>;
  presentAlert(alert: CarPlayAlert): Promise<void>;
  dismissAlert(): Promise<void>;
}
