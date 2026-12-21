import { displayDistance, type CameraIndex, type LatLng, type Place } from '@sightroute/core';

import type {
  CarPlayAlert,
  CarPlayCommands,
  CarPlayEventName,
  CarPlayEvents,
  CarPlayListItem,
  CarPlayMapConfig,
  CarPlayState,
  CarPlayTrip,
} from '../../modules/carplay';
import { getCameraIndex } from '../data/useCameraIndex';
import { carplayStrings } from '../i18n/carplay';
import { useTripHub, type TripView } from '../nav/tripHub';
import { getSearchBias } from '../routing/location';
import { planTrip, type PlanError } from '../routing/planTrip';
import { MIN_QUERY_LENGTH, searchPlaces } from '../routing/searchPlaces';
import { usePlaces } from '../state/places';
import { roadAvoidsOf, useSettings, whenSettingsHydrated } from '../state/settings';
import { useTrip } from '../state/trip';
import { cameraAlertFor } from './alerts';
import { guidanceFor } from './maneuvers';
import {
  PLACES_LIST_ID,
  RESULTS_LIST_ID,
  placeItem,
  placesList,
  tripPreviewFor,
} from './summaries';
import { useCarPlayUi } from './uiStore';

const t = carplayStrings;

/** The native module as the controller uses it: its commands, and its events. */
export interface CarPlayNative extends CarPlayCommands {
  addListener<E extends CarPlayEventName>(event: E, listener: CarPlayEvents[E]): { remove(): void };
}

export interface CarPlayControllerDeps {
  native: CarPlayNative;
  searchPlaces: typeof searchPlaces;
  planTrip: typeof planTrip;
  getSearchBias: () => Promise<LatLng | undefined>;
  getCameraIndex: () => CameraIndex | null;
  /** Resolves when stored settings have been read. */
  whenReady: () => Promise<void>;
  now: () => Date;
  /** Typing pause before a search is sent, as on the phone. */
  searchDelayMs: number;
}

export const defaultCarPlayDeps: Omit<CarPlayControllerDeps, 'native'> = {
  searchPlaces,
  planTrip,
  getSearchBias,
  getCameraIndex,
  whenReady: whenSettingsHydrated,
  now: () => new Date(),
  searchDelayMs: 300,
};

const BUTTON = {
  search: 'search',
  places: 'places',
  cancel: 'cancel',
  end: 'end',
  mute: 'mute',
  zoomIn: 'zoom-in',
  zoomOut: 'zoom-out',
  recenter: 'recenter',
  pan: 'pan',
} as const;

const MAP_BUTTONS: CarPlayMapConfig['mapButtons'] = [
  { id: BUTTON.zoomIn, systemImage: 'plus' },
  { id: BUTTON.zoomOut, systemImage: 'minus' },
  { id: BUTTON.recenter, systemImage: 'location.fill' },
  { id: BUTTON.pan, systemImage: 'arrow.up.and.down.and.arrow.left.and.right' },
];

// Built when used, not at import: the strings follow the language in use, which can change (or
// be read from Settings) after this module loads.
function browseMap(): CarPlayMapConfig {
  return {
    leadingButtons: [{ id: BUTTON.search, title: t.buttons.search }],
    trailingButtons: [{ id: BUTTON.places, title: t.buttons.places }],
    mapButtons: MAP_BUTTONS,
  };
}

function previewMap(): CarPlayMapConfig {
  return {
    leadingButtons: [{ id: BUTTON.cancel, title: t.buttons.cancel }],
    trailingButtons: [],
    mapButtons: MAP_BUTTONS,
  };
}

const SETUP_MAP: CarPlayMapConfig = { leadingButtons: [], trailingButtons: [], mapButtons: [] };

function planErrorText(error: PlanError): readonly string[] {
  switch (error) {
    case 'unavailable':
      return t.planning.unavailable;
    case 'no_route':
      return t.planning.noRoute;
    case 'no_location':
      return t.planning.noLocation;
  }
}

/**
 * - `off`: no car connected (or settings not read yet).
 * - `setup`: the app was never set up on the phone; the car shows a note and the map.
 * - `browse`: the map with Search and Places, and the trip preview.
 * - `trip`: a trip is running, on either display.
 */
type Mode = 'off' | 'setup' | 'browse' | 'trip';

function isRunning(view: TripView): boolean {
  return view.nav.status === 'starting' || view.nav.status === 'active';
}

function notice(id: string, titleVariants: readonly string[]): CarPlayAlert {
  return { id, titleVariants: [...titleVariants], actions: [{ id: 'ok', title: t.buttons.ok }] };
}

/**
 * Drives the CarPlay display. It owns no trip logic: search, planning, the trip itself, guidance
 * and camera alerts are the phone's own code and stores. This turns the car's buttons and
 * templates into calls on them, and their state into what CarPlay's templates show.
 *
 * Not a React component, because it has to work with no phone screen mounted (the app was
 * launched by the car) and its output is native templates, not views.
 *
 * `start()` asks the native side for its state instead of waiting for a connect event: the car
 * is usually connected before JavaScript has loaded.
 */
export function createCarPlayController(deps: CarPlayControllerDeps) {
  const { native } = deps;
  const run = (command: Promise<unknown>): void => {
    command.catch(() => undefined);
  };

  let mode: Mode = 'off';
  let connected = false;
  let ready = false;
  let syncing = false;
  let syncAgain = false;

  // Search.
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchAbort: AbortController | undefined;
  let lastQuery = '';
  let searchHits = new Map<string, Place>();
  const listHits = new Map<string, Map<string, Place>>();

  // Planning and the trip preview.
  let planAbort: AbortController | undefined;
  let previewSeq = 0;
  let preview: { id: string } | null = null;

  // What the car was last told about the running trip, so only changes are sent.
  let tripKey: string | undefined;
  let guidanceStarted = false;
  let barKey: string | undefined;
  let guidanceKey: string | undefined;
  let alertId: string | undefined;

  function resetTripRecord(): void {
    tripKey = undefined;
    guidanceStarted = false;
    barKey = undefined;
    guidanceKey = undefined;
    alertId = undefined;
  }

  function stopSearching(): void {
    if (searchTimer !== undefined) clearTimeout(searchTimer);
    searchTimer = undefined;
    searchAbort?.abort();
    searchAbort = undefined;
  }

  function stopPlanning(): void {
    planAbort?.abort();
    planAbort = undefined;
  }

  function closePreview(): void {
    if (preview) run(native.hideTripPreviews());
    preview = null;
    if (useCarPlayUi.getState().preview) useCarPlayUi.setState({ preview: null });
  }

  function enterSetup(): void {
    mode = 'setup';
    run(native.configureMap(SETUP_MAP));
    run(native.presentAlert(notice('setup', t.setup)));
  }

  function enterBrowse(): void {
    const from = mode;
    mode = 'browse';
    if (from === 'setup') run(native.dismissAlert());
    run(native.configureMap(browseMap()));
  }

  function tripFor(view: TripView): CarPlayTrip | null {
    const route = view.nav.route;
    if (!route) return null;
    const end = view.nav.destination ?? route.shape[route.shape.length - 1];
    if (!end) return null;
    const units = useSettings.getState().units;
    const name = route.summary.trim();
    return {
      id: `guidance:${route.id}`,
      destinationName: view.nav.destination?.name ?? name,
      destination: { lat: end.lat, lon: end.lon },
      origin: route.shape[0],
      choices: [
        {
          id: route.id,
          distance: displayDistance(route.distanceMeters, units),
          timeSeconds: Math.round(route.durationSeconds),
          summaryVariants: [name ? t.preview.via(name) : t.preview.route],
          additionalInformationVariants: [],
          selectionSummaryVariants: [],
        },
      ],
    };
  }

  function leaveTrip(view: TripView | null): void {
    if (guidanceStarted) run(native.finishNavigation(view?.nav.status === 'arrived'));
    if (alertId !== undefined) run(native.dismissNavigationAlert());
    resetTripRecord();
    useCarPlayUi.getState().recenter();
  }

  function showTrip(view: TripView): void {
    const { nav } = view;
    const destination = nav.destination;
    const key =
      view.mode === 'drive'
        ? 'drive'
        : `route:${destination ? `${destination.lat},${destination.lon}` : ''}`;

    if (mode !== 'trip' || tripKey !== key) {
      // A trip begins (or a different one replaces it): clear the car's screen for guidance.
      if (mode === 'trip') leaveTrip(null);
      if (mode === 'setup') run(native.dismissAlert());
      mode = 'trip';
      tripKey = key;
      stopSearching();
      stopPlanning();
      closePreview();
      run(native.setPanning(false));
      run(native.popToRoot());
      useCarPlayUi.getState().recenter();
    }

    const nextBarKey = String(view.muted);
    if (barKey !== nextBarKey) {
      barKey = nextBarKey;
      run(
        native.configureMap({
          leadingButtons: [{ id: BUTTON.end, title: t.buttons.end }],
          trailingButtons: [
            { id: BUTTON.mute, title: view.muted ? t.buttons.unmute : t.buttons.mute },
          ],
          mapButtons: MAP_BUTTONS,
        }),
      );
    }

    if (view.mode === 'route') {
      if (!guidanceStarted) {
        const trip = tripFor(view);
        if (trip) {
          guidanceStarted = true;
          run(native.startNavigation(trip));
        }
      }
      if (guidanceStarted) {
        const pause = nav.rerouting
          ? t.trip.rerouting
          : nav.rerouteUnavailable
            ? t.trip.rerouteUnavailable
            : !nav.route || !nav.progress
              ? t.trip.locating
              : null;
        if (pause !== null) {
          const nextKey = `pause:${pause}`;
          if (guidanceKey !== nextKey) {
            guidanceKey = nextKey;
            run(native.pauseNavigation(nav.rerouting ? 'rerouting' : 'loading', pause));
          }
        } else if (nav.route && nav.progress) {
          const guidance = guidanceFor(
            nav.route,
            nav.progress,
            useSettings.getState().units,
            nav.tripStops,
          );
          const nextKey = JSON.stringify(guidance);
          if (guidanceKey !== nextKey) {
            guidanceKey = nextKey;
            run(native.updateGuidance(guidance));
          }
        }
      }
    }

    // The camera warning: one banner per camera, taken down when the camera is passed.
    const nextAlertId = view.alert?.camera.id;
    if (nextAlertId !== alertId) {
      alertId = nextAlertId;
      if (view.alert) {
        run(
          native.presentNavigationAlert(cameraAlertFor(view.alert, useSettings.getState().units)),
        );
      } else {
        run(native.dismissNavigationAlert());
      }
    }
  }

  function syncOnce(): void {
    if (!connected || !ready) return;
    const hub = useTripHub.getState();
    const view = hub.view;

    if (view && isRunning(view)) {
      showTrip(view);
      return;
    }

    if (mode === 'trip') leaveTrip(view);
    if (!useSettings.getState().onboarded) {
      if (mode !== 'setup') enterSetup();
    } else if (mode !== 'browse') {
      enterBrowse();
    }

    // A trip the car was running is over: say why if it could not run, and let its host go.
    if (hub.carTrip && view?.host === 'carplay') {
      if (view.nav.status === 'error') {
        const text = view.nav.error === 'permission' ? t.trip.permission : t.trip.unavailable;
        run(native.presentAlert(notice('trip-error', text)));
      }
      hub.endCarTrip();
    }
  }

  /** Brings the car's display in line with the app. Safe to call from inside itself. */
  function sync(): void {
    if (syncing) {
      syncAgain = true;
      return;
    }
    syncing = true;
    try {
      do {
        syncAgain = false;
        syncOnce();
      } while (syncAgain);
    } finally {
      syncing = false;
    }
  }

  function connect(state: CarPlayState): void {
    connected = true;
    useCarPlayUi.setState({
      connected: true,
      scheme: state.colorScheme,
      layout: { size: state.size, safeArea: state.safeArea },
    });
    void deps.whenReady().then(() => {
      ready = true;
      sync();
    });
  }

  function disconnect(): void {
    connected = false;
    mode = 'off';
    stopSearching();
    stopPlanning();
    preview = null;
    resetTripRecord();
    useCarPlayUi.setState({ connected: false, preview: null, following: true, zoomOffset: 0 });
  }

  async function answerSearch(text: string, requestId: number): Promise<void> {
    const abort = new AbortController();
    searchAbort = abort;
    let items: CarPlayListItem[] = [];
    try {
      const near = await deps.getSearchBias();
      const places = await deps.searchPlaces(text, { near, signal: abort.signal });
      if (abort.signal.aborted) return;
      searchHits = new Map(places.map((place, i) => [`hit:${i}`, place]));
      items = places.map((place, i) => placeItem(place, `hit:${i}`));
    } catch {
      if (abort.signal.aborted) return;
    }
    run(native.setSearchResults(requestId, items));
  }

  function onSearchText(text: string, requestId: number): void {
    stopSearching();
    lastQuery = text;
    if (text.trim().length < MIN_QUERY_LENGTH) {
      searchHits = new Map();
      run(native.setSearchResults(requestId, []));
      return;
    }
    searchTimer = setTimeout(() => {
      searchTimer = undefined;
      void answerSearch(text, requestId);
    }, deps.searchDelayMs);
  }

  /** The keyboard's search key: a full search, shown as a list. */
  async function onSearchSubmit(): Promise<void> {
    stopSearching();
    const abort = new AbortController();
    searchAbort = abort;
    let places: Place[] = [];
    let failed = false;
    try {
      const near = await deps.getSearchBias();
      // No business-search fallback: CarPlay has no room for the credit TomTom results need.
      places = await deps.searchPlaces(lastQuery, {
        full: true,
        near,
        signal: abort.signal,
        fallback: false,
      });
    } catch {
      failed = true;
    }
    if (abort.signal.aborted || mode !== 'browse') return;
    listHits.set(RESULTS_LIST_ID, new Map(places.map((place, i) => [`result:${i}`, place])));
    run(
      native.showList({
        id: RESULTS_LIST_ID,
        title: t.results.title,
        sections: places.length
          ? [{ items: places.map((p, i) => placeItem(p, `result:${i}`)) }]
          : [],
        emptyTitle: failed ? t.results.unavailableTitle : t.results.emptyTitle,
        emptySubtitle: failed ? t.results.unavailableSubtitle : t.results.emptySubtitle,
      }),
    );
  }

  /** Plans to a place and offers the routes, as the phone's route preview does. */
  async function choose(place: Place, remember: boolean): Promise<void> {
    if (mode !== 'browse') return;
    stopSearching();
    stopPlanning();
    closePreview();
    if (remember) usePlaces.getState().addRecent(place);
    useTrip.getState().setDestination(place);
    run(native.popToRoot());

    const abort = new AbortController();
    planAbort = abort;
    const settings = useSettings.getState();
    const index = deps.getCameraIndex();
    const result = await deps.planTrip({
      destination: place,
      privacy: settings.privacyRouteDefault,
      index,
      units: settings.units,
      avoidEnforcement: settings.avoidEnforcementCameras,
      speedLimits: settings.showSpeedLimit,
      roadAvoids: roadAvoidsOf(settings),
      signal: abort.signal,
    });
    if (abort.signal.aborted || mode !== 'browse') return;
    planAbort = undefined;

    if (result.error) {
      run(native.presentAlert(notice('plan-error', planErrorText(result.error))));
      return;
    }
    const plan = result.data;
    const trip = useTrip.getState();
    trip.setPlanned(plan, plan.mode === 'privacy');
    preview = { id: `preview:${++previewSeq}` };
    useCarPlayUi.setState({
      following: false,
      preview: { routes: plan.routes, selectedId: plan.recommendedId, destination: place },
    });
    run(native.configureMap(previewMap()));
    run(
      native.showTripPreviews(
        tripPreviewFor({
          id: preview.id,
          plan,
          destination: place,
          origin: result.origin,
          index,
          alertTypes: settings.alertTypes,
          units: settings.units,
          now: deps.now(),
        }),
      ),
    );
  }

  function selectChoice(tripId: string, choiceId: string): boolean {
    if (!preview || preview.id !== tripId) return false;
    useTrip.getState().selectRoute(choiceId);
    const ui = useCarPlayUi.getState();
    if (ui.preview) useCarPlayUi.setState({ preview: { ...ui.preview, selectedId: choiceId } });
    return true;
  }

  function cancelPreview(): void {
    stopPlanning();
    closePreview();
    useTrip.getState().clear();
    useCarPlayUi.getState().recenter();
    run(native.configureMap(browseMap()));
  }

  /** Go: the CarPlay map starts hosting the trip; guidance follows once it has published it. */
  function startTrip(tripId: string, choiceId: string): void {
    // Browsing means no trip is running. A finished trip can still be on the phone's screen
    // (its arrival sheet): that never blocks a new one.
    if (mode !== 'browse') return;
    if (!selectChoice(tripId, choiceId)) return;
    closePreview();
    useCarPlayUi.getState().recenter();
    useTripHub.getState().startCarTrip();
  }

  function onBarButton(id: string): void {
    const view = useTripHub.getState().view;
    if (id === BUTTON.end) view?.nav.end();
    else if (id === BUTTON.mute) view?.setMuted(!view.muted);
    else if (mode !== 'browse') return;
    else if (id === BUTTON.search) run(native.showSearch());
    else if (id === BUTTON.cancel) cancelPreview();
    else if (id === BUTTON.places) {
      const { list, byId } = placesList(usePlaces.getState());
      listHits.set(PLACES_LIST_ID, byId);
      run(native.showList(list));
    }
  }

  function onMapButton(id: string): void {
    const ui = useCarPlayUi.getState();
    if (id === BUTTON.zoomIn) ui.zoomBy(1);
    else if (id === BUTTON.zoomOut) ui.zoomBy(-1);
    else if (id === BUTTON.pan) run(native.setPanning(true));
    else if (id === BUTTON.recenter) {
      run(native.setPanning(false));
      ui.recenter();
    }
  }

  function start(): () => void {
    const subscriptions = [
      native.addListener('onConnect', connect),
      native.addListener('onDisconnect', disconnect),
      native.addListener('onLayout', (layout) => useCarPlayUi.setState({ layout })),
      native.addListener('onAppearance', (e) => useCarPlayUi.setState({ scheme: e.colorScheme })),
      native.addListener('onBarButton', (e) => onBarButton(e.id)),
      native.addListener('onMapButton', (e) => onMapButton(e.id)),
      native.addListener('onPanning', (e) => {
        if (e.active) useCarPlayUi.setState({ following: false });
      }),
      native.addListener('onPan', (e) => useCarPlayUi.getState().pan(e.kind, e.dx, e.dy)),
      native.addListener('onSearchText', (e) => onSearchText(e.text, e.requestId)),
      native.addListener('onSearchSelect', (e) => {
        const place = searchHits.get(e.id);
        if (place) void choose(place, true);
      }),
      native.addListener('onSearchSubmit', () => void onSearchSubmit()),
      native.addListener('onListSelect', (e) => {
        const place = listHits.get(e.listId)?.get(e.itemId);
        if (place) void choose(place, e.itemId !== 'home' && e.itemId !== 'work');
      }),
      native.addListener('onRouteChoiceSelected', (e) => void selectChoice(e.tripId, e.choiceId)),
      native.addListener('onTripStart', (e) => startTrip(e.tripId, e.choiceId)),
      native.addListener('onNavigationCancelled', () => useTripHub.getState().view?.nav.end()),
      native.addListener('onNavigationAlertDismissed', (e) => {
        const view = useTripHub.getState().view;
        if (e.reason === 'user' && view?.alert?.camera.id === e.id) view.dismissAlert();
      }),
      native.addListener('onAlertAction', () => run(native.dismissAlert())),
    ];
    const unsubscribeHub = useTripHub.subscribe(sync);
    const unsubscribeSettings = useSettings.subscribe((now, before) => {
      if (now.onboarded !== before.onboarded || now.units !== before.units) {
        // Units are part of what was sent: send guidance again in the new ones.
        guidanceKey = undefined;
        sync();
      }
    });

    native
      .getState()
      .then((state) => {
        if (state.connected && !connected) connect(state);
      })
      .catch(() => undefined);

    return () => {
      for (const s of subscriptions) s.remove();
      unsubscribeHub();
      unsubscribeSettings();
      disconnect();
    };
  }

  return { start };
}
