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

  it('reads TomTom’s categories, which are words rather than ids', () => {
    expect(businessCategoryKey('petrol station')).toBe('petrol_station');
    expect(businessCategoryKey('café/pub')).toBe('cafe_pub');
    expect(businessCategoryKey('Hotel/Motel')).toBe('hotel_motel');
    setLanguagePreference('es');
    expect(businessCategoryName('petrol station')).toBe('Gasolinera');
    expect(businessCategoryName('café/pub')).toBe('Café');
    expect(businessCategoryName('hospital/polyclinic')).toBe('Hospital');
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
});
