# Release process

How Sightroute versions, tags, builds and ships. One-time account setup is in
[owner-setup.md](owner-setup.md).

## Versioning rule (the owner's, from 2026-12-21)

| Stage                                   | App version (what TestFlight and the store show) | Each update is                             |
| --------------------------------------- | ------------------------------------------------ | ------------------------------------------ |
| TestFlight, before the App Store launch | **1.0.0**, fixed in `apps/mobile/app.config.ts`  | a new **build** of 1.0.0 (build number +1) |
| After the App Store launch              | semantic versioning: 1.0.1, 1.1.0, 2.0.0         | a new version                              |

Builds 0.1.0 to 0.4.0 went to TestFlight under an earlier 0.x scheme; the `v0.x` tags and
`CHANGELOG.md` entries stay as history. From then on every TestFlight upload is version 1.0.0
with a higher build number.

## During TestFlight: how an update ships

1. Merge the work into `main` (squash merge, so each PR title becomes one Conventional Commit).
2. Run the **EAS build** workflow with profile `production` and submit (see below). EAS raises the
   build number; the version stays 1.0.0.
3. The workflow records the upload as a GitHub **pre-release** tagged `v1.0.0-build.N`, with the
   commits since the previous TestFlight build as notes, and keeps the old 0.x releases marked as
   pre-releases.
4. In App Store Connect, add the build to the tester groups. The first 1.0.0 build needs Beta App
   Review for external testers; later 1.0.0 builds usually go straight through.

The **Release Please** workflow (`.github/workflows/release-please.yml`) is paused (manual run
only) while the app is in TestFlight, so no release pull requests or version tags are made.

## After the App Store launch: Conventional Commits drive the version

Turn the `push: branches: [main]` trigger in `release-please.yml` back on, set the version in
`app.config.ts` back to the root `package.json` version, and seed release-please at 1.0.0 (a
commit with the footer `Release-As: 1.0.0`). From then on
[release-please](https://github.com/googleapis/release-please) reads the commits on `main`:

- `feat:` → minor bump. `fix:`, `perf:` and `revert:` → patch bump.
- `feat!:` or a `BREAKING CHANGE:` footer → major bump.
- `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `style:`, `build:` → no release on their own.

It opens a pull request like `chore(main): release 1.1.0`; merging it tags `v1.1.0` and makes the
GitHub Release. Apple's `CFBundleShortVersionString` accepts only dot-separated integers, so
versions stay plain numbers.

## App version and build numbers (EAS remote versioning)

There are two numbers on every build:

| Number                                    | iOS name                          | Android name  | Where it comes from                                                                       |
| ----------------------------------------- | --------------------------------- | ------------- | ----------------------------------------------------------------------------------------- |
| App version (what users see)              | `CFBundleShortVersionString`      | `versionName` | `APP_STORE_VERSION` in `app.config.ts` (1.0.0 during TestFlight; see the versioning rule) |
| Build number (must increase every upload) | `CFBundleVersion` (`buildNumber`) | `versionCode` | Stored on Expo's servers                                                                  |

`apps/mobile/eas.json` sets `"appVersionSource": "remote"` and `"autoIncrement": true` on the
`production` profile. Expo's docs say that with the remote source, Expo's servers "store and
manage" the build numbers, which "are considered the source of truth", and the first build starts
at 1 when none exist yet ([Expo: app versions](https://docs.expo.dev/build-reference/app-versions/)).
Each production build increments the build number automatically, so you never edit it.

Useful commands (run in `apps/mobile`):

```bash
npx eas-cli@latest build:version:get                 # show the current remote build numbers
npx eas-cli@latest build:version:set -p ios          # set it, e.g. after a manual upload
npx eas-cli@latest build:version:sync -p android     # write remote numbers into local native files
```

So `0.1.0 (1)`, `0.1.0 (2)` and `0.1.1 (3)` are normal: the build number keeps rising across
versions.

## Building

Run **Actions → EAS build → Run workflow** on GitHub:

| Input    | Choices             | Notes                                                                                                                                                                                 |
| -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| platform | android, ios, all   | `all` runs both jobs.                                                                                                                                                                 |
| profile  | preview, production | `preview`: internal distribution (Android APK, iOS ad hoc for registered devices). `production`: store builds (Android AAB, iOS App Store build) with auto-incremented build numbers. |
| submit   | on/off              | Only for `production`: Android submits to the Play internal track, iOS to TestFlight.                                                                                                 |

Where each platform builds:

- **Android** builds on EAS cloud servers. The job queues the build and finishes; follow progress
  on expo.dev. With submit on, EAS submits the finished build itself.
- **iOS** builds on GitHub's `xcode-27` runner with `eas build --local`, with Xcode 27.1 selected,
  because full iPhone Duo support needs the iOS 27.1 SDK. The `.ipa` is attached to the workflow
  run as an artifact for 14 days. Expo's cloud image for SDK 58 (`sdk-58`) reportedly also ships
  Xcode 27.1 (not verified here), so a cloud iOS build may work too. The local path costs
  nothing on a public repository and pins the exact Xcode.

You can also build from the owner's Mac: `cd apps/mobile && npx eas-cli@latest build --platform ios --profile production --local`.

## Tracks

### iOS: TestFlight

1. **Internal testing**: the owner and App Store Connect users. Builds are available minutes
   after processing, with no review.
2. **External testing with a public link**: add a group under TestFlight → External Testing,
   submit the build for Beta App Review (the first build of a version needs a full review), then
   **Create Public Link**. Apple allows up to 10,000 external testers per app
   ([Apple: invite external testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers)).
3. **App Store**: only from 1.0.0, after the RC phase.

### Android: Play testing tracks

1. **Internal testing**: up to 100 testers, available within minutes, may skip full review.
   `eas submit` sends production builds here.
2. **Closed testing**: email lists or a Google Group, with an opt-in link once the app status is
   "Published". Promote a build from internal testing in Play Console.
3. **Open testing** and **Production**: only from 1.0.0.

The owner's account is an organization account. Google documents the 12-tester / 14-day
closed-test requirement for **personal** accounts created after 13 November 2023
([Google: app testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)).

## App Store listing (EAS Metadata)

The listing is in `apps/mobile/store.config.json` (English and Spanish (Mexico)), with the copy
explained in `store/app-store.md` and `store/es-MX.md`. `apps/mobile/store.config.cjs` adds what
must not be committed and is the file `eas metadata:push` reads (`metadataPath` in `eas.json`).

**To push:** run **Actions → Store metadata → Run workflow** on `main`. It changes the listing
only; it uploads no build and submits nothing. It needs a processed build in App Store Connect and
an editable version (one that is in review has to be removed from review first).

EAS CLI's code falls back to the App Store Connect API key stored on EAS for `eas submit`, so the
`EXPO_TOKEN` secret should be enough (not yet run). The key's role has to allow editing app
information (Admin or App Manager). If Apple refuses it, replace the key on EAS with
`npx eas-cli@latest credentials --platform ios` (step 11 of `docs/owner-setup.md`). Add these GitHub Actions secrets (Settings → Secrets and variables → Actions) to
fill the remaining fields:

| Secret                  | Value                                                                  |
| ----------------------- | ---------------------------------------------------------------------- |
| `APP_STORE_COPYRIGHT`   | Year and rights holder. With it, the push also sets the version number |
| `APP_REVIEW_FIRST_NAME` | App Review contact (all four, or none)                                 |
| `APP_REVIEW_LAST_NAME`  |                                                                        |
| `APP_REVIEW_EMAIL`      | An address that receives mail                                          |
| `APP_REVIEW_PHONE`      | With `+` and the country code                                          |

With `APP_STORE_COPYRIGHT` set, the push renames the editable App Store version to 1.0.0, or
creates it. Without it, the push writes to whichever version is editable and leaves its number and
copyright alone. The review notes come from the first text block of `store/review-notes.md`.

To push from your own machine, set the same variables and run
`npx eas-cli@latest metadata:push` in `apps/mobile`. `npx eas-cli@latest metadata:lint` checks the
file without signing in. A push overwrites what was typed by hand in the same fields.

**Still done by hand in App Store Connect:**

- App Privacy answers (`store/privacy-labels.md`), price, availability and content rights.
- TestFlight test information and tester groups.
- Choosing the build and submitting for review.
- Screenshots (`store/screenshots.md`). Expo's documentation says EAS Metadata does not upload
  them; current EAS CLI (28.5.0) has a `screenshots` field in its schema, not used or tried here.
- Google Play, which EAS Metadata does not cover.

## Release checklist

- [ ] `npm run check` is green on `main`.
- [ ] Release PR reviewed and merged; tag and GitHub Release exist.
- [ ] EAS build workflow run for `production` on both platforms; builds appear in TestFlight and
      the Play internal track.
- [ ] Smoke test on the owner's iPhone Duo (folded, unfolded, half-folded) and an Android
      emulator: onboarding, map and cameras, alerts in Drive mode, a Privacy route, navigation in
      the background.
- [ ] Store listing claims still match the build (`store/`).
- [ ] Privacy answers still true (`store/privacy-labels.md`, `store/data-safety.md`).
- [ ] Promote to external TestFlight / closed testing when ready.
