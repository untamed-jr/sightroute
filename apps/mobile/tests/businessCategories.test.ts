import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { businessCategoriesEs } from '../src/i18n/es/businessCategories';
import {
  businessCategoriesEn,
  businessCategoryKey,
  businessCategoryName,
} from '../src/i18n/businessCategories';
import { setLanguagePreference } from '../src/i18n/language';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(() => setLanguagePreference('system'));

describe('business category names', () => {
  it('names the common Overture categories in English', () => {
    setLanguagePreference('en');
    expect(businessCategoryName('restaurant')).toBe('Restaurant');
    expect(businessCategoryName('coffee_shop')).toBe('Coffee shop');
    expect(businessCategoryName('gas_station')).toBe('Gas station');
    expect(businessCategoryName('grocery_store')).toBe('Grocery store');
    expect(businessCategoryName('church_cathedral')).toBe('Church');
  });

  it('names them in Spanish when the app is in Spanish', () => {
    setLanguagePreference('es');
    expect(businessCategoryName('restaurant')).toBe('Restaurante');
    expect(businessCategoryName('cafe')).toBe('Café');
    expect(businessCategoryName('gas_station')).toBe('Gasolinera');
    expect(businessCategoryName('grocery_store')).toBe('Tienda de comestibles');
    expect(businessCategoryName('pharmacy')).toBe('Farmacia');
    expect(businessCategoryName('hospital')).toBe('Hospital');
    expect(businessCategoryName('bank')).toBe('Banco');
    expect(businessCategoryName('hotel')).toBe('Hotel');
    expect(businessCategoryName('parking')).toBe('Estacionamiento');
    expect(businessCategoryName('school')).toBe('Escuela');
    expect(businessCategoryName('church_cathedral')).toBe('Iglesia');
    expect(businessCategoryName('convenience_store')).toBe('Tienda de conveniencia');
  });

  it('names the ids of Overture’s current taxonomy, which the index stores', () => {
    setLanguagePreference('es');
    expect(businessCategoryName('christian_place_of_worship')).toBe('Iglesia');
    expect(businessCategoryName('bank_or_credit_union')).toBe('Banco');
    expect(businessCategoryName('pharmacy_and_drug_store')).toBe('Farmacia');
    expect(businessCategoryName('parking_lot')).toBe('Estacionamiento');
    expect(businessCategoryName('casual_eatery')).toBe('Restaurante');
    expect(businessCategoryName('general_hospital')).toBe('Hospital');
  });

  it('reads a category written as words as well as one written as an id', () => {
    expect(businessCategoryKey('Gas station')).toBe('gas_station');
    expect(businessCategoryKey('café')).toBe('cafe');
    setLanguagePreference('es');
    expect(businessCategoryName('Gas station')).toBe('Gasolinera');
  });

  it('falls back to the id in plain English when it has no name for it', () => {
    setLanguagePreference('en');
    expect(businessCategoryName('mongolian_barbecue_restaurant')).toBe(
      'Mongolian barbecue restaurant',
    );
    setLanguagePreference('es');
    expect(businessCategoryName('mongolian_barbecue_restaurant')).toBe(
      'Mongolian barbecue restaurant',
    );
    expect(businessCategoryName('some.dotted_id')).toBe('Some dotted id');
  });

  it('shows nothing for no category', () => {
    expect(businessCategoryName(undefined)).toBeUndefined();
    expect(businessCategoryName('  ')).toBeUndefined();
    expect(businessCategoryName('__')).toBeUndefined();
  });

  it('has a Spanish name for every English one, and only those', () => {
    expect(Object.keys(businessCategoriesEs).sort()).toEqual(
      Object.keys(businessCategoriesEn).sort(),
    );
    for (const name of [
      ...Object.values(businessCategoriesEn),
      ...Object.values(businessCategoriesEs),
    ]) {
      expect(name.trim()).not.toBe('');
    }
  });

  it('keys every name by the form it is looked up in', () => {
    for (const key of Object.keys(businessCategoriesEn)) {
      expect(businessCategoryKey(key)).toBe(key);
    }
  });

  it('names kinds that used to show in English', () => {
    const examples = {
      bookstore: ['Bookstore', 'Librería'],
      cocktail_bar: ['Cocktail bar', 'Coctelería'],
      travel_service: ['Travel service', 'Servicios de viaje'],
      specialty_school: ['Specialty school', 'Escuela especializada'],
    } as const;
    for (const [id, [english, spanish]] of Object.entries(examples)) {
      setLanguagePreference('en');
      expect(businessCategoryName(id)).toBe(english);
      setLanguagePreference('es');
      expect(businessCategoryName(id)).toBe(spanish);
    }
  });

  it('keeps every name short enough for one line of a search result', () => {
    // Older names that are a little longer than the rest.
    const longer = new Set([
      'ev_charging_station',
      'electric_vehicle_station',
      'home_improvement_store',
    ]);
    const tooLong = [businessCategoriesEn, businessCategoriesEs].flatMap((names) =>
      Object.entries(names).filter(([key, name]) => name.length > 28 && !longer.has(key)),
    );
    expect(tooLong).toEqual([]);
  });

  it('writes no key twice', () => {
    // An object keeps only the last of two equal keys, so this reads the source.
    for (const file of ['businessCategories.ts', 'es/businessCategories.ts']) {
      const source = readFileSync(join(__dirname, '../src/i18n', file), 'utf8');
      const table = source.slice(source.indexOf('= {'), source.indexOf('\n}'));
      const keys = [...table.matchAll(/^ {2}'?(\w+)'?:/gm)].map((match) => match[1]);
      expect(keys).toHaveLength(Object.keys(businessCategoriesEn).length);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
