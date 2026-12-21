import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';

import { APP_STORE_VERSION } from '../app.config';
import store from '../store.config.json';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildStoreConfig, reviewNotes } = require('../store.config.cjs') as {
  buildStoreConfig: (env: Record<string, string>) => {
    apple: { version?: string; copyright?: string; review?: { notes: string; phone: string } };
  };
  reviewNotes: () => string;
};

const contact = {
  APP_REVIEW_FIRST_NAME: 'Test',
  APP_REVIEW_LAST_NAME: 'Person',
  APP_REVIEW_EMAIL: 'review@example.com',
  APP_REVIEW_PHONE: '+1 555 555 0100',
};

const locales = Object.entries(store.apple.info);
const doc = (file: string) => readFileSync(join(__dirname, '../../../store', file), 'utf8');

describe('store.config.json', () => {
  it('has English (U.S.) and Spanish (Mexico)', () => {
    expect(Object.keys(store.apple.info).sort()).toEqual(['en-US', 'es-MX']);
  });

  it.each(locales)('%s fits Apple’s limits', (_locale, info) => {
    expect(info.title.length).toBeLessThanOrEqual(30);
    expect(info.subtitle.length).toBeLessThanOrEqual(30);
    // Apple counts keywords in bytes.
    expect(Buffer.byteLength(info.keywords.join(','), 'utf8')).toBeLessThanOrEqual(100);
    expect(info.promoText.length).toBeLessThanOrEqual(170);
    expect(info.description.length).toBeLessThanOrEqual(4000);
    // Apple has no What's New on an app's first version.
    expect(info).not.toHaveProperty('releaseNotes');
    for (const url of [info.marketingUrl, info.supportUrl, info.privacyPolicyUrl]) {
      expect(url).toMatch(/^https:\/\/untamed-jr\.github\.io\/sightroute\//);
      expect(url.length).toBeLessThanOrEqual(255);
    }
  });

  it.each([
    ['en-US', 'app-store.md'],
    ['es-MX', 'es-MX.md'],
  ] as const)('%s copy matches store/%s', (locale, file) => {
    const { description, promoText } = store.apple.info[locale];
    for (const text of [description, promoText]) {
      expect(doc(file)).toContain(`\`\`\`text\n${text}\n\`\`\``);
    }
  });
});

describe('store.config.cjs', () => {
  it('keeps the contact and copyright out unless the environment has them', () => {
    const { apple } = buildStoreConfig({});
    expect(apple.review).toBeUndefined();
    expect(apple.version).toBeUndefined();
    expect(apple.copyright).toBeUndefined();
  });

  it('adds the version with the copyright, at the app’s store version', () => {
    const { apple } = buildStoreConfig({ APP_STORE_COPYRIGHT: '2026 Example' });
    expect(apple.copyright).toBe('2026 Example');
    expect(apple.version).toBe(APP_STORE_VERSION);
  });

  it('adds review details from a complete contact', () => {
    const { apple } = buildStoreConfig(contact);
    expect(apple.review?.phone).toBe(contact.APP_REVIEW_PHONE);
    expect(apple.review?.notes).toBe(reviewNotes());
    expect(reviewNotes().length).toBeLessThanOrEqual(4000);
  });

  it('refuses half a contact', () => {
    expect(() => buildStoreConfig({ APP_REVIEW_EMAIL: 'review@example.com' })).toThrow(
      'APP_REVIEW_PHONE',
    );
  });
});
