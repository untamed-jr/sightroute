// The store listing that `eas metadata:push` sends (eas.json `metadataPath`). The public copy
// is in store.config.json. What must not be committed to this public repository (the App Review
// contact and the copyright holder) comes from the environment (docs/release.md).
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const base = require('./store.config.json');

// Keep equal to APP_STORE_VERSION in app.config.ts (a test checks).
const APP_STORE_VERSION = '1.0.0';

const CONTACT = {
  firstName: 'APP_REVIEW_FIRST_NAME',
  lastName: 'APP_REVIEW_LAST_NAME',
  email: 'APP_REVIEW_EMAIL',
  phone: 'APP_REVIEW_PHONE',
};

/** The App Store Connect review notes: the first text block of store/review-notes.md. */
function reviewNotes() {
  const file = readFileSync(join(__dirname, '../../store/review-notes.md'), 'utf8');
  const block = /```text\n([\s\S]*?)\n```/.exec(file);
  if (!block) throw new Error('store/review-notes.md has no text block for the review notes');
  return block[1];
}

function buildStoreConfig(env = process.env) {
  const apple = { ...base.apple };

  // EAS sends the version and the copyright together, and a missing copyright would blank the
  // one in App Store Connect. So set both, or neither.
  const copyright = env.APP_STORE_COPYRIGHT?.trim();
  if (copyright) {
    apple.version = APP_STORE_VERSION;
    apple.copyright = copyright;
  }

  // Apple's review details need the whole contact, so it is all four or no review section.
  const names = Object.values(CONTACT);
  const set = names.filter((name) => env[name]?.trim());
  if (set.length > 0 && set.length < names.length) {
    const missing = names.filter((name) => !set.includes(name));
    throw new Error(`The App Review contact is incomplete. Also set ${missing.join(', ')}.`);
  }
  if (set.length === names.length) {
    apple.review = {
      ...Object.fromEntries(Object.entries(CONTACT).map(([key, name]) => [key, env[name].trim()])),
      demoRequired: false,
      notes: reviewNotes(),
    };
  }

  return { ...base, apple };
}

module.exports = () => buildStoreConfig();
module.exports.buildStoreConfig = buildStoreConfig;
module.exports.reviewNotes = reviewNotes;
