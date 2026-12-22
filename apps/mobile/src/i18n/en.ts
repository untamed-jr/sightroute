import type { CameraType, Units } from '@sightroute/core';
import type { ThemePreference } from '../state/settings';
import type { LanguagePreference } from './language';

/**
 * Every user-facing string in the app. Copy is about privacy and awareness:
 * never framed as getting around enforcement (see the plan's Global Constraints).
 */
export const en = {
  appName: 'Sightroute',

  common: {
    back: 'Back',
    close: 'Close',
    cancel: 'Cancel',
    opensInBrowser: 'Opens in your browser',
  },

  cameraTypes: {
    alpr: 'License plate readers',
    speed: 'Speed cameras',
    red_light: 'Red-light cameras',
  } satisfies Record<CameraType, string>,

  onboarding: {
    cards: [
      {
        title: 'See the cameras on your drive.',
        body: 'License plate readers, speed cameras and red-light cameras from OpenStreetMap, on a calm, clear map.',
      },
      {
        title: 'Route around them, or just get warned.',
        body: 'Choose a Privacy route that goes around plate readers, or drive as usual and hear a heads-up as you approach a camera.',
      },
      {
        title: 'Free. No account. Your saved places stay on your phone.',
        body: 'No ads, no tracking, nothing sold. Route points and search text go through our relay to its providers to get results. We don’t store them permanently or sell them.',
      },
    ],
    next: 'Next',
    skip: 'Skip intro',
    skipHint: 'Goes to the location step',
    step: (current: number, total: number) => `Step ${current} of ${total}`,
    location: {
      title: 'Show cameras near you',
      body: 'Sightroute uses your location while you use the app, to show cameras around you and alert you as you approach them.',
      privacy:
        'Alerts are worked out on your phone. Your location is never sent anywhere for them, and never stored.',
      continue: 'Continue',
      continueHint: 'Asks for location access while using the app',
      deniedTitle: 'Location is off',
      deniedBody:
        'No problem. The map, search and route planning still work. You can turn on location any time in your phone’s Settings.',
      done: 'Go to the map',
    },
  },

  settings: {
    title: 'Settings',
    sections: {
      alerts: 'Alerts',
      cameraTypes: 'Alert me about',
      privacyRoute: 'Privacy route',
      routeOptions: 'Route options',
      display: 'Map and display',
      cameraData: 'Camera data',
      yourData: 'Your data',
      about: 'About',
    },
    autoDriveAlerts: 'Automatic driving alerts',
    autoDriveAlertsHint:
      'With the map open, camera alerts and the speed limit start when you drive and stop when you park',
    alertSound: 'Sound',
    alertSoundHint: 'A soft chime as you approach a camera',
    alertVoice: 'Voice',
    alertVoiceHint: 'Says the camera type and distance',
    testVoice: 'Test voice',
    testVoiceHint: 'Speaks one line the way directions are spoken. Try it parked, with CarPlay on.',
    testVoicePlaying: 'Speaking…',
    testVoiceDone: {
      carplay: 'Played through CarPlay. No sound? Turn up the car’s volume while it speaks.',
      bluetooth: 'Played through Bluetooth.',
      phone: 'Played on the iPhone speaker.',
      other: 'Played. No sound? Turn up the volume while it speaks.',
    },
    testVoiceCall: 'Not played: directions stay silent during phone calls.',
    testVoiceFailed:
      'Didn’t finish playing. Another app or Siri may be using the sound. Try again.',
    alertHaptics: 'Vibration',
    alertDistance: 'Alert distance',
    alertDistanceHint: 'Further on faster roads',
    alertDistanceOptions: {
      imperial: { 300: '1,000 ft', 500: '0.3 mi', 800: '0.5 mi' },
      metric: { 300: '300 m', 500: '500 m', 800: '800 m' },
    } satisfies Record<Units, Record<number, string>>,
    privacyRouteDefault: 'Use Privacy route by default',
    privacyRouteDefaultHint: 'A route with no plate-reader cameras, where one is close enough',
    avoidEnforcement: 'Also avoid speed & red-light cameras',
    avoidEnforcementHint: 'Speed and red-light cameras always alert, whatever this is set to.',
    avoidTolls: 'Avoid tolls',
    avoidHighways: 'Avoid highways',
    avoidFerries: 'Avoid ferries',
    routeOptionsNote:
      'Applies to every route, Privacy route and reroutes included. Where there’s no other way, the route still uses them.',
    units: 'Units',
    unitOptions: { imperial: 'Miles', metric: 'Kilometers' } satisfies Record<Units, string>,
    theme: 'Map theme',
    themeOptions: {
      system: 'System',
      light: 'Light',
      dark: 'Dark',
    } satisfies Record<ThemePreference, string>,
    language: 'Language',
    languageHint:
      'System follows your phone’s language. The app returns to the map when it changes.',
    languageOptions: {
      system: 'System',
      en: 'English',
      es: 'Español',
    } satisfies Record<LanguagePreference, string>,
    keepAwake: 'Keep screen awake while driving',
    clearPlaces: 'Clear recent searches & favorites',
    clearPlacesHint: 'Removes recent searches, Home and Work from this phone',
    clearPlacesConfirmTitle: 'Clear recent searches & favorites?',
    clearPlacesConfirmBody: 'This removes your recent searches, Home and Work from this phone.',
    clearPlacesConfirm: 'Clear',
    resetSettings: 'Reset settings',
    resetSettingsHint: 'Puts every setting back to its default',
    resetSettingsConfirmTitle: 'Reset all settings?',
    resetSettingsConfirmBody:
      'Alerts, Privacy route and display settings go back to their defaults.',
    resetSettingsConfirm: 'Reset',
    dataStaysHere: 'Everything here is saved only on this phone.',
    about: 'About Sightroute',
  },

  cameraData: {
    title: 'Camera data',
    source: 'From OpenStreetMap',
    refresh: 'Refresh',
    refreshHint: 'Checks for newer camera data',
    loading: 'Checking for updates…',
    error: 'Couldn’t update. Using the camera data already on your phone.',
    bundled: 'Using the camera data built into the app',
    updatedToday: 'Updated today',
    updatedYesterday: 'Updated yesterday',
    updatedDaysAgo: (days: number) => `Updated ${days} days ago`,
    count: (count: number) =>
      `${count.toLocaleString('en-US')} ${count === 1 ? 'camera' : 'cameras'}`,
  },

  about: {
    title: 'About',
    tagline: 'Free forever. No ads, no tracking, no accounts.',
    version: (version: string) => `Version ${version}`,
    noCatch:
      'Sightroute is free, with no catch. There is no account to make, nothing is sold, and your saved places and searches stay on your phone. To plan a route or search, the route points and search text go through our relay to its providers. We don’t store them permanently or sell them.',
    sections: {
      openSource: 'Open source',
      data: 'Map and camera data',
      links: 'Links',
    },
    license: 'Sightroute is open source under the Apache License 2.0. Created by untamed-jr.',
    sourceCode: 'Source code',
    osmAttribution: '© OpenStreetMap contributors',
    osmBody:
      'Camera locations, offline speed limits and map data come from OpenStreetMap and are available under the Open Database License (ODbL).',
    osmCopyright: 'OpenStreetMap copyright and license',
    tiles: 'Map tiles by OpenFreeMap',
    routing: 'Routes and search: Powered by Geoapify, using OpenStreetMap data',
    geoapify: 'Powered by Geoapify',
    backups:
      'When Geoapify is busy: search by LocationIQ and routes by openrouteservice (HeiGIT), using OpenStreetMap data',
    locationiq: 'Search by LocationIQ.com',
    openrouteservice: '© openrouteservice by HeiGIT | Data from OpenStreetMap',
    businesses:
      'Business search: places from Overture Maps Foundation open data (CDLA-Permissive-2.0, including data from Meta, Microsoft, Foursquare and others), kept by Sightroute.',
    overture: 'Overture Maps Foundation',
    privacyPolicy: 'Privacy policy',
    website: 'Website',
    websiteHint: 'Sightroute’s website, with support and ways to help',
  },
} as const;

export type Strings = typeof en;
