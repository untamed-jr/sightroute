import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Camera, Place, RouteProgress } from '@sightroute/core';

import type { CarPlayEventName, CarPlayGuidance, CarPlayState } from '../modules/carplay';
import {
  createCarPlayController,
  type CarPlayControllerDeps,
  type CarPlayNative,
} from '../src/carplay/controller';
import { carplayEn } from '../src/i18n/carplay';
import { carplayEs } from '../src/i18n/es/carplay';
import { setLanguagePreference } from '../src/i18n/language';
import { useCarPlayUi } from '../src/carplay/uiStore';
import type { LocationAccess } from '../src/nav/locationRequest';
import { useTripHub, type TripHost, type TripView } from '../src/nav/tripHub';
import type { Navigation } from '../src/nav/useNavigation';
import type { PlanTripResult } from '../src/routing/planTrip';
import { usePlaces } from '../src/state/places';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';
import { eastRoute, eastRouteWithStops, planOf } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-location', () => ({}));
jest.mock('../src/data/useCameraIndex', () => ({ getCameraIndex: () => null }));

const LIBRARY: Place = { id: 'lib', name: 'Library', label: 'Library, Main St', lat: 0, lon: 0.02 };
const CAR: CarPlayState = {
  connected: true,
  colorScheme: 'dark',
  size: { width: 800, height: 480 },
  safeArea: { top: 40, left: 300, bottom: 0, right: 0 },
};

const COMMANDS = [
  'configureMap',
  'setPanning',
  'setGuidanceColor',
  'showSearch',
  'setSearchResults',
  'showList',
  'popToRoot',
  'showTripPreviews',
  'hideTripPreviews',
  'startNavigation',
  'updateGuidance',
  'pauseNavigation',
  'finishNavigation',
  'presentNavigationAlert',
  'dismissNavigationAlert',
  'presentAlert',
  'dismissAlert',
] as const;

function fakeNative(state: CarPlayState) {
  const listeners = new Map<string, (event: never) => void>();
  const calls: [string, ...unknown[]][] = [];
  const native: Record<string, unknown> = {
    getState: jest.fn(async () => state),
    addListener: (event: string, listener: (event: never) => void) => {
      listeners.set(event, listener);
      return { remove: () => listeners.delete(event) };
    },
  };
  for (const name of COMMANDS) {
    native[name] = async (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  }
  return {
    native: native as unknown as CarPlayNative,
    calls,
    listeners,
    emit(event: CarPlayEventName, payload: object = {}) {
      listeners.get(event)?.(payload as never);
    },
    names: () => calls.map((c) => c[0]),
    last: (name: string) => calls.filter((c) => c[0] === name).pop(),
    count: (name: string) => calls.filter((c) => c[0] === name).length,
  };
}

function navOf(partial: Partial<Navigation> = {}): Navigation {
  return {
    mode: 'route',
    status: 'active',
    weakSignal: false,
    rerouting: false,
    rerouteUnavailable: false,
    rerouteDegraded: false,
    offRoute: false,
    stopsReached: 0,
    stopsAhead: 0,
    stops: [],
    tripStops: [],
    end: jest.fn(),
    ...partial,
  };
}

function viewOf(host: TripHost, nav: Navigation, extra: Partial<TripView> = {}): TripView {
  return {
    host,
    mode: nav.mode,
    nav,
    alert: null,
    muted: false,
    setMuted: jest.fn(),
    dismissAlert: jest.fn(),
    ...extra,
  };
}

const progress = (toManeuver: number, remaining: number): RouteProgress =>
  ({
    maneuverIndex: 1,
    distanceToManeuverMeters: toManeuver,
    remainingMeters: remaining,
    remainingSeconds: remaining / 10,
  }) as RouteProgress;

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setup(overrides: Partial<CarPlayControllerDeps> = {}, state: CarPlayState = CAR) {
  const car = fakeNative(state);
  const route = eastRoute('east', 2000);
  const planTrip = jest.fn<CarPlayControllerDeps['planTrip']>(async () => ({
    data: planOf(route),
    origin: { lat: 0, lon: 0 },
  }));
  const searchPlaces = jest.fn<CarPlayControllerDeps['searchPlaces']>(async () => [LIBRARY]);
  const controller = createCarPlayController({
    native: car.native,
    searchPlaces,
    planTrip,
    getSearchBias: async () => undefined,
    getCameraIndex: () => null,
    getLocationAccess: async () => 'granted',
    requestLocationAccess: async () => true,
    whenReady: async () => undefined,
    now: () => new Date(2026, 0, 5, 17, 0, 0),
    searchDelayMs: 300,
    locationCheckMs: 5000,
    ...overrides,
  });
  const stop = controller.start();
  return { car, route, planTrip, searchPlaces, stop };
}

let stop: (() => void) | undefined;

beforeEach(() => {
  jest.useFakeTimers();
  useSettings.setState({ onboarded: true, units: 'imperial', privacyRouteDefault: true });
  usePlaces.setState({ recents: [], home: undefined, work: undefined });
  useTrip.getState().clear();
  useTripHub.setState({ view: null, carTrip: null });
  useCarPlayUi.setState({
    connected: false,
    preview: null,
    following: true,
    zoomOffset: 0,
    locationAccess: null,
    place: null,
    overview: false,
  });
});

afterEach(() => {
  stop?.();
  stop = undefined;
  jest.useRealTimers();
});

describe('connecting', () => {
  it('asks the native side for its state, since the car connects before JavaScript loads', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    expect(useCarPlayUi.getState()).toMatchObject({
      connected: true,
      scheme: 'dark',
      layout: { size: CAR.size, safeArea: CAR.safeArea },
    });
    const config = s.car.last('configureMap')![1] as { leadingButtons: { id: string }[] };
    expect(config.leadingButtons.map((b) => b.id)).toEqual(['search']);
  });

  it('labels its buttons in the language in use, not the one at import', async () => {
    setLanguagePreference('es');
    try {
      const s = setup();
      stop = s.stop;
      await flush();
      const config = s.car.last('configureMap')![1] as {
        leadingButtons: { title: string }[];
        trailingButtons: { title: string }[];
      };
      expect(config.leadingButtons[0]!.title).toBe('Buscar');
      expect(config.trailingButtons[0]!.title).toBe('Lugares');
    } finally {
      setLanguagePreference('en');
    }
  });

  it('does nothing until a car connects, then sets up on the connect event', async () => {
    const s = setup({}, { ...CAR, connected: false });
    stop = s.stop;
    await flush();
    expect(s.car.calls).toEqual([]);
    s.car.emit('onConnect', CAR);
    await flush();
    expect(s.car.count('configureMap')).toBe(1);
  });

  it('waits for stored settings before deciding what to show', async () => {
    let ready: () => void = () => undefined;
    const s = setup({ whenReady: () => new Promise<void>((resolve) => (ready = resolve)) });
    stop = s.stop;
    await flush();
    // Only the panel's color, which no setting changes.
    expect(s.car.names()).toEqual(['setGuidanceColor']);
    ready();
    await flush();
    expect(s.car.count('configureMap')).toBe(1);
  });

  it('follows the car’s light and dark and its layout', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    s.car.emit('onAppearance', { colorScheme: 'light' });
    s.car.emit('onLayout', { size: { width: 1, height: 2 }, safeArea: CAR.safeArea });
    expect(useCarPlayUi.getState()).toMatchObject({
      scheme: 'light',
      layout: { size: { width: 1 } },
    });
  });
});

const titlesOf = (call: [string, ...unknown[]] | undefined) =>
  (call![1] as { titleVariants: string[] }).titleVariants;

async function pick(s: ReturnType<typeof setup>) {
  s.car.emit('onSearchText', { text: 'library', requestId: 1 });
  jest.advanceTimersByTime(300);
  await flush();
  s.car.emit('onSearchSelect', { id: 'hit:0' });
  await flush();
}

describe('before setup on the phone', () => {
  it('searches, offers routes and starts a trip on the default settings, and leaves setup undone', async () => {
    useSettings.getState().resetAll();
    expect(useSettings.getState().onboarded).toBe(false);
    const s = setup();
    stop = s.stop;
    await flush();
    const map = s.car.last('configureMap')![1] as {
      leadingButtons: { id: string }[];
      mapButtons: unknown[];
    };
    expect(map.leadingButtons.map((b) => b.id)).toEqual(['search']);
    expect(map.mapButtons).toHaveLength(4);
    // Nothing to read or dismiss first.
    expect(s.car.count('presentAlert')).toBe(0);

    await pick(s);
    expect(s.planTrip).toHaveBeenCalledWith(
      expect.objectContaining({ privacy: true, units: 'imperial', speedLimits: true }),
    );
    const trip = s.car.last('showTripPreviews')![1] as { id: string };
    s.car.emit('onTripStart', { tripId: trip.id, choiceId: 'east' });
    expect(useTripHub.getState().carTrip).not.toBeNull();
    useTripHub
      .getState()
      .publish(viewOf('carplay', navOf({ route: s.route, destination: LIBRARY })));
    expect(s.car.count('startNavigation')).toBe(1);
    useTripHub
      .getState()
      .publish(
        viewOf('carplay', navOf({ route: s.route, destination: LIBRARY, status: 'arrived' })),
      );
    expect(useSettings.getState().onboarded).toBe(false);
  });

  it('finishing setup on the phone changes nothing on the car’s display', async () => {
    useSettings.setState({ onboarded: false });
    const s = setup();
    stop = s.stop;
    await flush();
    await pick(s);
    const before = s.car.calls.length;
    useSettings.setState({ onboarded: true });
    await flush();
    expect(s.car.calls).toHaveLength(before);
  });
});

describe('location access', () => {
  function withAccess(initial: LocationAccess, answered = false) {
    const location = { access: initial };
    const requestLocationAccess = jest.fn(
      // By default the prompt is never answered, as when the phone is out of sight.
      () => (answered ? Promise.resolve(true) : new Promise<boolean>(() => undefined)),
    );
    const planTrip = jest.fn(async (): Promise<PlanTripResult> =>
      location.access === 'granted'
        ? { data: planOf(eastRoute('east', 2000)), origin: { lat: 0, lon: 0 } }
        : { error: 'no_location' },
    );
    const s = setup({
      getLocationAccess: async () => location.access,
      requestLocationAccess,
      planTrip,
    });
    stop = s.stop;
    return { ...s, location, requestLocationAccess };
  }

  it('not asked yet: asks once, says what is missing, and waits for no answer', async () => {
    const s = withAccess('undetermined');
    await flush();
    expect(s.requestLocationAccess).toHaveBeenCalledTimes(1);
    // The map and its buttons come first; the notice goes over them.
    expect(s.car.names()).toEqual(['setGuidanceColor', 'configureMap', 'presentAlert']);
    expect(titlesOf(s.car.last('presentAlert'))[0]).toMatch(/needs location access/);

    s.car.emit('onAlertAction', { alertId: 'location', actionId: 'ok' });
    jest.advanceTimersByTime(5000);
    await flush();
    jest.advanceTimersByTime(5000);
    await flush();
    expect(s.car.count('presentAlert')).toBe(1);
    expect(s.requestLocationAccess).toHaveBeenCalledTimes(1);

    s.car.emit('onBarButton', { id: 'search' });
    expect(s.car.count('showSearch')).toBe(1);
  });

  it('takes the notice down and starts following once location is granted', async () => {
    const s = withAccess('undetermined');
    await flush();
    expect(useCarPlayUi.getState().locationAccess).toBe('undetermined');
    s.location.access = 'granted';
    jest.advanceTimersByTime(5000);
    await flush();
    expect(s.car.count('dismissAlert')).toBe(1);
    expect(useCarPlayUi.getState().locationAccess).toBe('granted');
    expect(jest.getTimerCount()).toBe(0);
    await pick(s);
    expect(s.car.count('showTripPreviews')).toBe(1);
  });

  it('reads the answer as soon as the prompt is answered', async () => {
    const s = withAccess('undetermined', true);
    s.requestLocationAccess.mockImplementation(async () => {
      s.location.access = 'granted';
      return true;
    });
    await flush();
    await flush();
    expect(useCarPlayUi.getState().locationAccess).toBe('granted');
  });

  it('denied: never asks, says it is off once per run, and search still finds places', async () => {
    const s = withAccess('denied');
    await flush();
    expect(s.requestLocationAccess).not.toHaveBeenCalled();
    expect(titlesOf(s.car.last('presentAlert'))[0]).toMatch(/^Location is off/);
    s.car.emit('onAlertAction', { alertId: 'location', actionId: 'ok' });
    s.car.emit('onDisconnect');
    s.car.emit('onConnect', CAR);
    await flush();
    expect(s.car.count('presentAlert')).toBe(1);

    await pick(s);
    expect(titlesOf(s.car.last('presentAlert'))[0]).toMatch(/route can’t be planned/);
    expect(s.car.count('showTripPreviews')).toBe(0);
    // The map shows the place picked instead; recenter lets go of it.
    expect(useCarPlayUi.getState().place).toEqual({ lat: LIBRARY.lat, lon: LIBRARY.lon });
    s.car.emit('onMapButton', { id: 'recenter' });
    expect(useCarPlayUi.getState().place).toBeNull();
  });

  it('asks again when a place is picked and location was never answered', async () => {
    const s = withAccess('undetermined');
    await flush();
    await pick(s);
    expect(s.requestLocationAccess).toHaveBeenCalledTimes(2);
    expect(titlesOf(s.car.last('presentAlert'))[0]).toMatch(/needs location access/);
  });

  it('granted but no position: does not claim location is off', async () => {
    const s = setup({
      planTrip: jest.fn(async (): Promise<PlanTripResult> => ({ error: 'no_location' })),
    });
    stop = s.stop;
    await flush();
    await pick(s);
    expect(titlesOf(s.car.last('presentAlert'))[0]).toMatch(/can’t get your location/);
    expect(useCarPlayUi.getState().place).toBeNull();
  });

  it('a trip started on the phone clears the notice from the car’s display', async () => {
    const s = withAccess('denied');
    await flush();
    useTripHub.getState().publish(viewOf('phone', navOf({ route: s.route, destination: LIBRARY })));
    expect(s.car.count('dismissAlert')).toBe(1);
    expect(s.car.count('startNavigation')).toBe(1);
  });

  it('stops looking when the car disconnects', async () => {
    const s = withAccess('denied');
    await flush();
    expect(jest.getTimerCount()).toBe(1);
    s.car.emit('onDisconnect');
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([
    ['English', carplayEn],
    ['Spanish', carplayEs],
  ])('never tells the driver to use the phone (%s)', (_name, words) => {
    const texts = JSON.stringify([words.location, words.planning, words.trip]);
    expect(texts).not.toMatch(/iphone|phone|tel[eé]fono|settings|ajustes|unlock|desbloque/i);
  });
});

describe('map buttons', () => {
  it('zooms from the whole country to a street when there is no position to center on', () => {
    const ui = useCarPlayUi.getState();
    ui.setOverview(true);
    ui.zoomBy(-1);
    expect(useCarPlayUi.getState().zoomOffset).toBe(0);
    for (let i = 0; i < 20; i++) ui.zoomBy(1);
    expect(useCarPlayUi.getState().zoomOffset).toBe(12);
    // The first position arrives: back to the usual zoom around the car.
    ui.setOverview(false);
    expect(useCarPlayUi.getState().zoomOffset).toBe(0);

    // A driver looking around keeps the view, and zooming never goes the wrong way.
    ui.setOverview(true);
    for (let i = 0; i < 8; i++) ui.zoomBy(1);
    ui.pan('step', 1, 0);
    ui.setOverview(false);
    ui.zoomBy(1);
    expect(useCarPlayUi.getState().zoomOffset).toBe(8);
    ui.zoomBy(-1);
    expect(useCarPlayUi.getState().zoomOffset).toBe(7);
  });

  it('colors the guidance panel like the turn banner, in the car’s light or dark', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    expect(s.car.last('setGuidanceColor')).toEqual(['setGuidanceColor', '#111925']);
    s.car.emit('onAppearance', { colorScheme: 'light' });
    expect(s.car.last('setGuidanceColor')).toEqual(['setGuidanceColor', '#14213D']);
  });

  it('zooms, pans and recenters the map through the UI store', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    s.car.emit('onMapButton', { id: 'zoom-in' });
    expect(useCarPlayUi.getState().zoomOffset).toBe(1);
    s.car.emit('onMapButton', { id: 'pan' });
    expect(s.car.last('setPanning')).toEqual(['setPanning', true]);
    s.car.emit('onPanning', { active: true });
    s.car.emit('onPan', { kind: 'step', dx: 1, dy: 0 });
    expect(useCarPlayUi.getState()).toMatchObject({ following: false, move: { dx: 1 } });
    s.car.emit('onMapButton', { id: 'recenter' });
    expect(s.car.last('setPanning')).toEqual(['setPanning', false]);
    expect(useCarPlayUi.getState()).toMatchObject({ following: true, zoomOffset: 0 });
  });
});

describe('search and saved places', () => {
  it('searches after a typing pause, through the app’s search, and only for the latest text', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    s.car.emit('onBarButton', { id: 'search' });
    expect(s.car.count('showSearch')).toBe(1);

    s.car.emit('onSearchText', { text: 'li', requestId: 1 });
    expect(s.car.last('setSearchResults')).toEqual(['setSearchResults', 1, []]);
    s.car.emit('onSearchText', { text: 'lib', requestId: 2 });
    s.car.emit('onSearchText', { text: 'libr', requestId: 3 });
    jest.advanceTimersByTime(300);
    await flush();
    expect(s.searchPlaces).toHaveBeenCalledTimes(1);
    expect(s.searchPlaces.mock.calls[0]![0]).toBe('libr');
    expect(s.car.last('setSearchResults')).toEqual([
      'setSearchResults',
      3,
      [{ id: 'hit:0', title: 'Library', subtitle: 'Library, Main St', systemImage: undefined }],
    ]);
  });

  it('answers with no results when search fails', async () => {
    const s = setup({
      searchPlaces: jest.fn(async () => {
        throw new Error('offline');
      }),
    });
    stop = s.stop;
    await flush();
    s.car.emit('onSearchText', { text: 'library', requestId: 7 });
    jest.advanceTimersByTime(300);
    await flush();
    expect(s.car.last('setSearchResults')).toEqual(['setSearchResults', 7, []]);
  });

  it('shows full results as a list for the keyboard’s search key', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    s.car.emit('onSearchText', { text: 'library', requestId: 1 });
    s.car.emit('onSearchSubmit');
    await flush();
    expect(s.searchPlaces.mock.calls[0]).toEqual([
      'library',
      expect.objectContaining({ full: true }),
    ]);
    const list = s.car.last('showList')![1] as { id: string; sections: { items: unknown[] }[] };
    expect(list.id).toBe('results');
    expect(list.sections[0]!.items).toHaveLength(1);

    s.car.emit('onListSelect', { listId: 'results', itemId: 'result:0' });
    await flush();
    expect(useTrip.getState().destination).toEqual(LIBRARY);
    expect(usePlaces.getState().recents).toEqual([LIBRARY]);
  });

  it('lists the places the phone keeps, and plans to the one picked', async () => {
    usePlaces.setState({ home: LIBRARY });
    const s = setup();
    stop = s.stop;
    await flush();
    s.car.emit('onBarButton', { id: 'places' });
    const list = s.car.last('showList')![1] as { sections: { items: { id: string }[] }[] };
    expect(list.sections[0]!.items[0]!.id).toBe('home');
    s.car.emit('onListSelect', { listId: 'places', itemId: 'home' });
    await flush();
    expect(s.planTrip).toHaveBeenCalledTimes(1);
    // Home is already saved: it is not added to recents.
    expect(usePlaces.getState().recents).toEqual([]);
  });
});

describe('route preview', () => {
  it('plans with the Privacy route and avoid settings of the shared store', async () => {
    useSettings.setState({
      privacyRouteDefault: false,
      avoidEnforcementCameras: true,
      avoidHighways: true,
    });
    const s = setup();
    stop = s.stop;
    await flush();
    await pick(s);
    expect(s.planTrip).toHaveBeenCalledWith(
      expect.objectContaining({
        destination: LIBRARY,
        privacy: false,
        avoidEnforcement: true,
        roadAvoids: ['highways'],
        units: 'imperial',
        index: null,
      }),
    );
  });

  it('shows the planned routes as a trip preview and keeps the trip store in step', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    await pick(s);
    const trip = s.car.last('showTripPreviews')![1] as { id: string; choices: { id: string }[] };
    expect(trip.choices.map((c) => c.id)).toEqual(['east']);
    expect(useTrip.getState()).toMatchObject({ destination: LIBRARY, selectedRouteId: 'east' });
    expect(useTrip.getState().planned?.routes).toHaveLength(1);
    expect(useCarPlayUi.getState().preview).toMatchObject({ selectedId: 'east' });
    expect(useCarPlayUi.getState().following).toBe(false);
    expect(
      (s.car.last('configureMap')![1] as { leadingButtons: { id: string }[] }).leadingButtons[0]!
        .id,
    ).toBe('cancel');

    s.car.emit('onBarButton', { id: 'cancel' });
    expect(s.car.count('hideTripPreviews')).toBe(1);
    expect(useTrip.getState().destination).toBeUndefined();
    expect(useCarPlayUi.getState().preview).toBeNull();
  });

  it.each([
    ['no_location', /location/i],
    ['no_route', /route/i],
    ['unavailable', /unavailable/i],
  ] as const)('says why when planning fails (%s)', async (error, words) => {
    const s = setup({ planTrip: jest.fn(async (): Promise<PlanTripResult> => ({ error })) });
    stop = s.stop;
    await flush();
    await pick(s);
    expect(s.car.count('showTripPreviews')).toBe(0);
    const alert = s.car.last('presentAlert')![1] as { titleVariants: string[] };
    expect(alert.titleVariants[0]).toMatch(words);
    s.car.emit('onAlertAction', { alertId: 'plan-error', actionId: 'ok' });
    expect(s.car.count('dismissAlert')).toBe(1);
  });

  it('says why planning failed in the language in use', async () => {
    setLanguagePreference('es');
    try {
      const s = setup({
        planTrip: jest.fn(async (): Promise<PlanTripResult> => ({ error: 'no_route' })),
      });
      stop = s.stop;
      await flush();
      await pick(s);
      const alert = s.car.last('presentAlert')![1] as { titleVariants: string[] };
      expect(alert.titleVariants[0]).toBe('No hay una ruta transitable a este lugar.');
    } finally {
      setLanguagePreference('en');
    }
  });

  it('starts a trip hosted by the car on Go, with the chosen route', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    await pick(s);
    const trip = s.car.last('showTripPreviews')![1] as { id: string };
    s.car.emit('onRouteChoiceSelected', { tripId: trip.id, choiceId: 'east' });
    s.car.emit('onTripStart', { tripId: 'stale', choiceId: 'east' });
    expect(useTripHub.getState().carTrip).toBeNull();
    s.car.emit('onTripStart', { tripId: trip.id, choiceId: 'east' });
    expect(useTripHub.getState().carTrip).not.toBeNull();
    expect(useTrip.getState().selectedRouteId).toBe('east');
    expect(useCarPlayUi.getState()).toMatchObject({ preview: null, following: true });
  });
});

describe('starting a trip after another', () => {
  it('starts from the car while the phone still shows the last trip’s arrival', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const arrived = navOf({ route: s.route, destination: LIBRARY, status: 'arrived' });
    useTripHub.getState().publish(viewOf('phone', arrived));

    s.car.emit('onSearchText', { text: 'library', requestId: 1 });
    jest.advanceTimersByTime(300);
    await flush();
    s.car.emit('onSearchSelect', { id: 'hit:0' });
    await flush();
    const trip = s.car.last('showTripPreviews')![1] as { id: string };
    s.car.emit('onTripStart', { tripId: trip.id, choiceId: 'east' });
    expect(useTripHub.getState().carTrip).not.toBeNull();
  });
});

describe('a running trip', () => {
  const camera = { id: 'cam-1', type: 'alpr', lat: 0, lon: 0.01 } as Camera;

  it('shows a trip started on the phone: guidance, estimates and an End button', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const nav = navOf({ route: s.route, destination: LIBRARY, status: 'starting' });
    useTripHub.getState().publish(viewOf('phone', nav));

    expect(s.car.count('startNavigation')).toBe(1);
    expect(s.car.last('startNavigation')![1]).toMatchObject({
      destinationName: 'Library',
      choices: [{ id: 'east' }],
    });
    expect(s.car.last('pauseNavigation')).toEqual([
      'pauseNavigation',
      'loading',
      'Finding your location…',
    ]);
    const bar = s.car.last('configureMap')![1] as {
      leadingButtons: { id: string }[];
      trailingButtons: { title: string }[];
    };
    expect(bar.leadingButtons.map((b) => b.id)).toEqual(['end']);
    expect(bar.trailingButtons[0]!.title).toBe('Mute');

    const active = { ...nav, status: 'active' as const, progress: progress(800, 800) };
    useTripHub.getState().publish(viewOf('phone', active));
    expect(s.car.last('updateGuidance')![1]).toMatchObject({
      maneuvers: [{ key: 'east:1', distance: { value: 0.5, unit: 'miles' } }],
      trip: { distance: { value: 0.5, unit: 'miles' } },
    });
    // The session was started once, and a fix that changes nothing a driver reads sends nothing.
    useTripHub.getState().publish(viewOf('phone', { ...active, progress: progress(799, 799) }));
    expect(s.car.count('startNavigation')).toBe(1);
    expect(s.car.count('updateGuidance')).toBe(1);
    useTripHub.getState().publish(viewOf('phone', { ...active, progress: progress(400, 400) }));
    expect(s.car.count('updateGuidance')).toBe(2);
  });

  it('ignores search and places while a trip runs', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    useTripHub.getState().publish(viewOf('phone', navOf({ route: s.route, destination: LIBRARY })));
    s.car.emit('onBarButton', { id: 'search' });
    s.car.emit('onBarButton', { id: 'places' });
    expect(s.car.count('showSearch')).toBe(0);
    expect(s.car.count('showList')).toBe(0);
  });

  it('says it is rerouting, then shows the new route’s guidance', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const nav = navOf({ route: s.route, destination: LIBRARY, progress: progress(800, 800) });
    useTripHub.getState().publish(viewOf('phone', nav));
    useTripHub.getState().publish(viewOf('phone', { ...nav, rerouting: true }));
    useTripHub.getState().publish(viewOf('phone', { ...nav, rerouting: true }));
    expect(s.car.count('pauseNavigation')).toBe(1);
    expect(s.car.last('pauseNavigation')).toEqual(['pauseNavigation', 'rerouting', 'Rerouting…']);

    const rerouted = { ...nav, route: eastRoute('east-2', 1500), progress: progress(700, 700) };
    useTripHub.getState().publish(viewOf('phone', rerouted));
    expect(s.car.count('startNavigation')).toBe(1);
    expect(s.car.last('updateGuidance')![1]).toMatchObject({ maneuvers: [{ key: 'east-2:1' }] });
  });

  it('warns about a camera once and takes the warning down when it is passed', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const nav = navOf({ route: s.route, destination: LIBRARY, progress: progress(800, 800) });
    const dismissAlert = jest.fn();
    const alert = { camera, distanceMeters: 150 };
    useTripHub.getState().publish(viewOf('phone', nav, { alert, dismissAlert }));
    useTripHub
      .getState()
      .publish(viewOf('phone', nav, { alert: { camera, distanceMeters: 90 }, dismissAlert }));
    expect(s.car.count('presentNavigationAlert')).toBe(1);
    expect(s.car.last('presentNavigationAlert')![1]).toMatchObject({
      id: 'cam-1',
      titleVariants: ['License plate camera ahead, 500 ft', 'License plate camera'],
    });

    // Timing out on the car's display leaves the phone's card alone; the driver's tap hides it.
    s.car.emit('onNavigationAlertDismissed', { id: 'cam-1', reason: 'timeout' });
    expect(dismissAlert).not.toHaveBeenCalled();
    s.car.emit('onNavigationAlertDismissed', { id: 'cam-1', reason: 'user' });
    expect(dismissAlert).toHaveBeenCalledTimes(1);

    useTripHub.getState().publish(viewOf('phone', nav));
    expect(s.car.count('dismissNavigationAlert')).toBe(1);
  });

  it('shows camera warnings in Drive mode without starting guidance', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const nav = navOf({ mode: 'drive' });
    useTripHub.getState().publish(viewOf('phone', nav, { alert: { camera, distanceMeters: 150 } }));
    expect(s.car.count('startNavigation')).toBe(0);
    expect(s.car.count('presentNavigationAlert')).toBe(1);
  });

  it('ends and mutes the shared trip from the car’s buttons', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const nav = navOf({ route: s.route, destination: LIBRARY });
    const setMuted = jest.fn();
    useTripHub.getState().publish(viewOf('phone', nav, { setMuted }));
    s.car.emit('onBarButton', { id: 'mute' });
    expect(setMuted).toHaveBeenCalledWith(true);
    useTripHub.getState().publish(viewOf('phone', nav, { setMuted, muted: true }));
    expect(
      (s.car.last('configureMap')![1] as { trailingButtons: { title: string }[] })
        .trailingButtons[0]!.title,
    ).toBe('Unmute');

    s.car.emit('onBarButton', { id: 'end' });
    s.car.emit('onNavigationCancelled');
    expect(nav.end).toHaveBeenCalledTimes(2);
  });

  it('finishes guidance when the trip ends on the phone, and goes back to browsing', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const nav = navOf({ route: s.route, destination: LIBRARY });
    useTripHub.getState().publish(viewOf('phone', nav));
    useTripHub.getState().publish(viewOf('phone', { ...nav, status: 'ended' }));
    expect(s.car.last('finishNavigation')).toEqual(['finishNavigation', false]);
    expect(
      (s.car.last('configureMap')![1] as { leadingButtons: { id: string }[] }).leadingButtons[0]!
        .id,
    ).toBe('search');
    useTripHub.getState().retract('phone');
    expect(s.car.count('finishNavigation')).toBe(1);
  });

  it('keeps guiding through a stop of a phone trip: the stop is named, and nothing finishes', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const gas: Place = { id: 'gas', name: 'Corner Gas', label: 'Corner Gas', lat: 0, lon: 0.01 };
    const route = eastRouteWithStops([1000]);
    const nav = navOf({
      route,
      destination: LIBRARY,
      stops: [gas],
      tripStops: [gas],
      stopsAhead: 1,
      progress: progress(200, 1200),
    });
    useTripHub.getState().publish(viewOf('phone', nav));
    expect(s.car.count('startNavigation')).toBe(1);
    const guidance = () => s.car.last('updateGuidance')![1] as CarPlayGuidance;
    expect(guidance().maneuvers[0]).toMatchObject({
      key: 'east-stops:1',
      instructionVariants: ['Stop: Corner Gas'],
    });

    // The stop is reached: the trip goes on to the destination, on the same CarPlay session.
    useTripHub.getState().publish(
      viewOf('phone', {
        ...nav,
        stops: [],
        stopsAhead: 0,
        stopsReached: 1,
        lastStop: gas,
        progress: { ...progress(900, 900), maneuverIndex: 3 },
      }),
    );
    expect(s.car.count('finishNavigation')).toBe(0);
    expect(s.car.count('startNavigation')).toBe(1);
    expect(guidance().maneuvers[0]!.key).toBe('east-stops:3');
  });

  it('marks arrival, and lets go of a trip the car was hosting', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    useTripHub.getState().startCarTrip();
    const nav = navOf({ route: s.route, destination: LIBRARY });
    useTripHub.getState().publish(viewOf('carplay', nav));
    expect(s.car.count('startNavigation')).toBe(1);
    useTripHub.getState().publish(viewOf('carplay', { ...nav, status: 'arrived' }));
    expect(s.car.last('finishNavigation')).toEqual(['finishNavigation', true]);
    expect(useTripHub.getState().carTrip).toBeNull();
  });

  it('says why a trip started in the car could not run', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    useTripHub.getState().startCarTrip();
    const nav = navOf({ route: s.route, status: 'error', error: 'permission' });
    useTripHub.getState().publish(viewOf('carplay', nav));
    expect(s.car.count('startNavigation')).toBe(0);
    expect(
      (s.car.last('presentAlert')![1] as { titleVariants: string[] }).titleVariants[0],
    ).toMatch(/location/i);
    expect(useTripHub.getState().carTrip).toBeNull();
  });

  it('moves guidance to a different trip when the phone takes over', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    useTripHub.getState().startCarTrip();
    useTripHub
      .getState()
      .publish(viewOf('carplay', navOf({ route: s.route, destination: LIBRARY })));
    const other: Place = { ...LIBRARY, id: 'other', name: 'Cafe', lon: 0.05 };
    useTripHub.getState().endCarTrip();
    useTripHub
      .getState()
      .publish(viewOf('phone', navOf({ route: eastRoute('b', 5000), destination: other })));
    expect(s.car.count('finishNavigation')).toBe(1);
    expect(s.car.count('startNavigation')).toBe(2);
    expect(s.car.last('startNavigation')![1]).toMatchObject({ destinationName: 'Cafe' });
  });

  it('picks a running trip up again when the car reconnects', async () => {
    const s = setup();
    stop = s.stop;
    await flush();
    const nav = navOf({ route: s.route, destination: LIBRARY, progress: progress(800, 800) });
    useTripHub.getState().publish(viewOf('phone', nav));
    s.car.emit('onDisconnect');
    expect(useCarPlayUi.getState().connected).toBe(false);
    useTripHub.getState().publish(viewOf('phone', { ...nav, progress: progress(300, 300) }));
    expect(s.car.count('updateGuidance')).toBe(1);

    s.car.emit('onConnect', CAR);
    await flush();
    expect(s.car.count('startNavigation')).toBe(2);
    expect(s.car.count('updateGuidance')).toBe(2);
  });
});
