import { describe, expect, it } from '@jest/globals';

import { en } from '../src/i18n/en';
import { appEs } from '../src/i18n/es/app';
import { accessibilityEs } from '../src/i18n/es/accessibility';
import { businessCategoriesEs } from '../src/i18n/es/businessCategories';
import { carplayEs } from '../src/i18n/es/carplay';
import { drivingEs } from '../src/i18n/es/driving';
import { liveActivityEs } from '../src/i18n/es/liveActivity';
import { mapEs } from '../src/i18n/es/map';
import { navEs } from '../src/i18n/es/nav';
import { notificationEs } from '../src/i18n/es/notifications';
import { reportEs } from '../src/i18n/es/report';
import { routingEs } from '../src/i18n/es/routing';
import { shortcutsEs } from '../src/i18n/es/shortcuts';
import { widgetEs } from '../src/i18n/es/widgets';
import { accessibilityEn } from '../src/i18n/accessibility';
import { businessCategoriesEn } from '../src/i18n/businessCategories';
import { carplayEn } from '../src/i18n/carplay';
import { drivingEn } from '../src/i18n/driving';
import { liveActivityEn } from '../src/i18n/liveActivity';
import { mapEn } from '../src/i18n/map';
import { navEn } from '../src/i18n/nav';
import { notificationEn } from '../src/i18n/notifications';
import { reportEn } from '../src/i18n/report';
import { routingEn } from '../src/i18n/routing';
import { shortcutsEn } from '../src/i18n/shortcuts';
import { widgetEn } from '../src/i18n/widgets';

const MODULES: Record<string, [unknown, unknown]> = {
  app: [en, appEs],
  accessibility: [accessibilityEn, accessibilityEs],
  businessCategories: [businessCategoriesEn, businessCategoriesEs],
  carplay: [carplayEn, carplayEs],
  driving: [drivingEn, drivingEs],
  liveActivity: [liveActivityEn, liveActivityEs],
  map: [mapEn, mapEs],
  nav: [navEn, navEs],
  notifications: [notificationEn, notificationEs],
  report: [reportEn, reportEs],
  routing: [routingEn, routingEs],
  shortcuts: [shortcutsEn, shortcutsEs],
  widgets: [widgetEn, widgetEs],
};

/** Every leaf path, with the kind of value it holds. Arrays are leaves of their own length. */
function shape(
  value: unknown,
  path = '',
  out: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === 'function') {
    out[path] = `function/${value.length}`;
  } else if (Array.isArray(value)) {
    out[`${path}.length`] = String(value.length);
    value.forEach((item, i) => shape(item, `${path}[${i}]`, out));
  } else if (typeof value === 'object' && value !== null) {
    for (const key of Object.keys(value)) {
      shape((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key, out);
    }
  } else {
    out[path] = typeof value;
  }
  return out;
}

function strings(
  value: unknown,
  path = '',
  out: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === 'string') out[path] = value;
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (typeof value === 'object' && value !== null) {
    for (const key of Object.keys(value)) {
      strings((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key, out);
    }
  }
  return out;
}

describe('Spanish has exactly the keys English has', () => {
  for (const [name, [english, spanish]] of Object.entries(MODULES)) {
    it(`${name}: same keys, array lengths, value kinds and function arities`, () => {
      expect(shape(spanish)).toEqual(shape(english));
    });
  }
});

/**
 * Strings that are the same in both languages on purpose: names, credit lines the licenses ask for
 * in their own words, units and numbers. Anything else equal to its English is an untranslated one.
 */
const SAME_ON_PURPOSE = new Set([
  'Sightroute',
  'OK',
  'OpenStreetMap',
  'mph',
  'km/h',
  '0.3 mi',
  '0.5 mi',
  '300 m',
  '500 m',
  '800 m',
  '© OpenStreetMap contributors',
  '© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap',
  'Powered by Geoapify',
  'Search by LocationIQ.com',
  '© openrouteservice by HeiGIT | Data from OpenStreetMap',
  'Overture Maps Foundation',
  'N',
  'English',
  'Español',
  'E',
  'S',
  // Kinds of business with the same name in Spanish (businessCategories).
  'Bar',
  'Boutique',
  'Café',
  'Casino',
  'Ferry',
  'Hospital',
  'Hotel',
  'Motel',
  'Poke',
  'Pub',
  'Ramen',
  'Spa',
  'Sushi',
]);

describe('nothing is left in English by accident', () => {
  for (const [name, [english, spanish]] of Object.entries(MODULES)) {
    it(`${name}: every Spanish string differs from its English, unless it is a name`, () => {
      const e = strings(english);
      const s = strings(spanish);
      const same = Object.keys(e).filter((k) => e[k] === s[k] && !SAME_ON_PURPOSE.has(e[k]!));
      expect(same).toEqual([]);
    });
  }
});

describe('Spanish copy rules', () => {
  const all = Object.values(MODULES).flatMap(([, spanish]) => Object.values(strings(spanish)));

  it('never uses the English feature name', () => {
    expect(all.filter((s) => /privacy route/i.test(s))).toEqual([]);
  });

  it('keeps the brand and OpenStreetMap names', () => {
    expect(appEs.appName).toBe('Sightroute');
    expect(all.some((s) => s.includes('OpenStreetMap'))).toBe(true);
  });

  it('uses the decimal point, not a decimal comma', () => {
    expect(all.filter((s) => /\d,\d{1,2}\b(?!\d)/.test(s) && !/\d,\d{3}/.test(s))).toEqual([]);
  });
});
