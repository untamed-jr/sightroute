# Siri, Shortcuts and widgets

Two ways into Sightroute without finding its icon first, both iOS only.

**Siri and the Shortcuts app.** Four actions, each with a phrase Siri knows as soon as the app is
installed (nothing to set up in the Shortcuts app):

- "Privacy route home with Sightroute"
- "Privacy route to work with Sightroute"
- "Drive with Sightroute"
- "Show cameras near me with Sightroute"

**Widgets.** One widget, "Cameras near you", in four sizes:

- Home Screen, small and medium: how many cameras were within a mile of the phone when Sightroute
  was last open, with one-tap links to **Privacy route home** and **Drive**;
- Lock Screen, circular and rectangular: the same count; a tap opens Drive.

Neither sends anything anywhere. The actions open the app; the widget reads a few numbers the app
left on the phone.

**Status:** the code is in the repository. Both are **off by default**, each behind its own build
flag. **No Swift in this feature has been compiled yet**: it was written on a machine without
Xcode. The first macOS CI run on `main` is its first compile (see
[What is verified](#what-is-verified)).

- [What the driver gets](#what-the-driver-gets)
- [How it is built](#how-it-is-built)
- [What the widget is given](#what-the-widget-is-given)
- [The build flags](#the-build-flags)
- [Signing: what each flag needs](#signing-what-each-flag-needs)
- [Owner steps: turning Siri and Shortcuts on](#owner-steps-turning-siri-and-shortcuts-on)
- [Owner steps: turning the widgets on](#owner-steps-turning-the-widgets-on)
- [Testing in the simulator](#testing-in-the-simulator)
- [What is verified](#what-is-verified)
- [Translation](#translation)
- [Known limits](#known-limits)

## What the driver gets

Every action and every widget tap opens the app and ends on a screen the app already has. What
happens next depends on who asked:

- **Siri or the Shortcuts app's own Sightroute actions** hand their link to the app in memory,
  not as a URL, so only the driver's own request can arrive that way. These act in one step.
- **A link** (`sightroute://…`) can be opened by any web page or app, so the app never sends
  anything or starts tracking on a link alone. Widget taps are links too (iOS opens them as
  URLs), and so is the Shortcuts app's "Open URL" action.

| Asked for                           | Siri / Shortcuts action                                                                                                                       | A link (web page, app, widget)                                                                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Privacy route home / to work        | The **route preview** for that place, with the Privacy route switch **on**, planning straight away. The driver taps Go.                       | The same preview with the place filled in, but nothing planned yet: a **Show routes** button plans the trip (and only then sends anything). Then Go. |
| The same, with Home or Work not set | Search opens, with a message: "Home isn’t set yet. Search for your home address, then long-press it in the results and choose “Set as Home”." | The same.                                                                                                                                            |
| Drive                               | Drive mode starts (camera alerts with no destination), the same Drive that starts on its own at driving speed.                                | "Start Drive?" first; Drive starts only on **Start Drive**. "Not now" opens the map.                                                                 |
| Show cameras near me                | The map, centred on the driver.                                                                                                               | The same: it sends nothing.                                                                                                                          |
| Any of them while a trip is running | The trip is left alone. A route action says "A trip is already running. End it first, then ask for the route again."                          | The same.                                                                                                                                            |

Every other screen is deep-linkable in expo-router, so links from outside the app also pass
`src/app/+native-intent.ts` (`externalLinkPath` in `src/shortcuts/links.ts`): a shortcut link
goes to its runner, Search, Settings and About open without their parameters, and anything else,
such as `sightroute://navigate?mode=drive`, opens the map.

**Why the route preview and not straight into guidance.** The preview is where the driver sees
what they are about to do: the arrival time, how many cameras the route passes, and the Standard
route beside the Privacy one. A voice command that started guidance at once would skip that, and
would start a trip on a slip of the tongue. It costs one tap (two from a link: Show routes, then
Go).

Asking for a Privacy route this way turns the switch on for that preview only. It does not change
the driver's saved "Privacy route by default" setting.

**The small widget does one thing.** iOS gives a small widget a single tap target. It opens the
Privacy route home once Home is set, and Drive until then; its label says which. The medium widget
has both links. Being links, both wait for a tap in the app (Show routes, or Start Drive).

## How it is built

The decisions are TypeScript and are the same with or without the flags; the Swift only passes a
link in, or draws what it was given.

- **Links.** `sightroute://shortcut/privacy-home`, `…/privacy-work`, `…/drive`,
  `…/cameras-nearby`, and `sightroute://drive`. They are ordinary expo-router routes
  (`src/app/shortcut/[action].tsx`, `src/app/drive.tsx`) and **work in every build**, flags or
  not. `src/shortcuts/links.ts` decides what each one does, from whether Home and Work are set
  and whether a trip is running; `ShortcutRunner.tsx` does it.
- **Siri and Shortcuts** (`modules/shortcuts`):
  - `app-target/SightrouteAppShortcuts.swift` holds the four App Intents and their phrases. iOS
    only finds App Shortcuts in the app's own target, so `plugins/withShortcuts.cjs` copies the
    file there, the way the CarPlay plugin adds its scene delegate.
  - Each intent opens the app (`openAppWhenRun`) and leaves its link for JavaScript in memory.
    It does not open a URL: when the intent itself starts the app, JavaScript is not listening
    yet and the link would be lost. The app picks the link up when it is ready, and again each
    time it comes to the front.
  - The pod `SightrouteShortcuts` (three small functions that hand the link over) is compiled
    into every iOS build, like the CarPlay and Live Activity modules. It holds no intent.
- **Widgets** (`modules/widgets`):
  - `targets/Widgets/` is the widget extension, SwiftUI with system fonts, colours and SF
    Symbols. `@bacons/apple-targets` generates its target during `expo prebuild`, as it does for
    the Live Activity.
  - The pod `SightrouteWidgets` has one job: write the snapshot to the App Group and ask iOS to
    redraw the widgets. It is compiled into every iOS build and does nothing unless the build
    names an App Group.
  - `src/widgets/snapshot.ts` builds the snapshot and `src/widgets/sync.ts` decides when to
    write it: when the map's "cameras near you" count changes, when Home is saved or removed,
    when the units change, and again once the count is 15 minutes old and the map reports it anew.
  - `plugins/withWidgets.cjs` adds the App Group to the app.

### One widget extension, not two

`@bacons/apple-targets` 5.0 can generate only one widget extension in a build (a second one
replaces the first). So a build has at most one:

| Build flags                                | The extension in the build                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------- |
| neither                                    | none                                                                                   |
| Live Activity only                         | `LiveActivity` (`app.sightroute.LiveActivity`), exactly as before                      |
| widgets, with or without the Live Activity | `Widgets` (`app.sightroute.Widgets`), which draws the widget **and** the Live Activity |

For that, the Live Activity's two Swift files are also in `targets/Widgets/`, and a test fails if
the copies differ. `plugins/withExtensionTargets.cjs` is the one place that generates a target.

## What the widget is given

The app and the widget extension are separate programs. The only thing they share is one small
record in the App Group `group.app.sightroute` (shared `UserDefaults`, key `snapshot`):

| Field                                         | Example                 | What it is                                       |
| --------------------------------------------- | ----------------------- | ------------------------------------------------ |
| `cameraCount`                                 | `12`                    | Cameras within a mile of the last known position |
| `updatedAtEpochSeconds`                       | `1797700000`            | When the app wrote it                            |
| `homeSet`                                     | `true`                  | Whether Home is saved. Not where it is           |
| `countCaption`                                | `cameras within 1 mile` | Wording, in the driver's units                   |
| `noCountText`, `routeHomeLabel`, `driveLabel` | `Drive`                 | Wording                                          |

**There are no coordinates in it**: no position, no Home or Work address, no place name, no camera
locations. This is checked three ways: the builder has no input a position could come in by; a
guard (`isCoordinateFree`) refuses to write a record with any other field, any nested value, or
any number that is not a whole count or time; and tests read the Swift on both sides to confirm
it has exactly these fields and does not use CoreLocation or the network.

The count is a number about a place, shown outside the app: on the Home Screen, and on the Lock
Screen if the driver puts the widget there. That is the driver's choice to make; nothing shows
until they add a widget. The record stays on the phone, is overwritten on every update, and is
removed when the app is uninstalled.

The widget never fetches anything and never asks for location. It shows what the app last wrote,
so the count is as old as the last time the app was open on the map; the medium widget says how
old.

## The build flags

| Flag                     | Adds to the iOS build                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SIGHTROUTE_SHORTCUTS=1` | One Swift file in the app target. No entitlement, no Info.plist key, no target.                                                                                                          |
| `SIGHTROUTE_WIDGETS=1`   | The `Widgets` extension target; the App Group entitlement on the app and on the extension; the Info.plist key `SightrouteAppGroup`; the extension's entry for EAS under `appExtensions`. |

Without a flag (the default) none of its additions is in the build, and the generated iOS project
is byte-for-byte what it was before this feature: one target, the same entitlements, the same
profiles. The two small pods are compiled in but nothing calls them.

The flags are independent of each other and of `SIGHTROUTE_CARPLAY` and
`SIGHTROUTE_LIVE_ACTIVITY`. Android is not affected by either.

Where to set them:

- **GitHub Actions → EAS build**: tick **shortcuts** or **widgets** for one run, or set the
  repository variable `SIGHTROUTE_SHORTCUTS` or `SIGHTROUTE_WIDGETS` to `1` to make every iOS
  build include it.
- **Locally**: `SIGHTROUTE_SHORTCUTS=1 SIGHTROUTE_WIDGETS=1 npx expo prebuild -p ios --clean`.
- **CI** (`ci.yml`) always prebuilds the iOS simulator build with both on, and fails if the App
  Intents or the widget extension were not compiled.

## Signing: what each flag needs

**Siri and Shortcuts: nothing.** App Shortcuts need no capability and no entitlement. Today's
profiles sign the build.

**Widgets: two things, both done by one EAS command.**

- The **app** gains the App Groups capability with the group `group.app.sightroute`. That is a
  new entitlement, so the app's App ID is updated and **its provisioning profile is regenerated**.
- The **extension** needs its own App ID, `app.sightroute.Widgets`, with the same App Group, and
  its own provisioning profile for each kind of build. It uses the same distribution certificate.

A profile that includes the App Group also signs builds made without the widgets flag, so
regenerating it does not break ordinary builds.

If the Live Activity is on as well, the `Widgets` extension draws it, and the build has no
`LiveActivity` target. A profile for `app.sightroute.LiveActivity` is then not used, and not
needed if it was never made.

## Owner steps: turning Siri and Shortcuts on

1. **Wait for a green CI run on `main`** with this code in it. The iOS job is the first time the
   Swift is compiled.
2. **Test in the simulator** on the Mac ([below](#testing-in-the-simulator)).
3. **Make a build.** GitHub → Actions → **EAS build** → Run workflow → platform `ios`, profile
   `preview`, tick **shortcuts**.
4. **Test on the iPhone:** say each of the four phrases to Siri, and find the four actions in
   the Shortcuts app under Sightroute.
5. **Make it the default:** repository → Settings → Secrets and variables → Actions → Variables →
   add `SIGHTROUTE_SHORTCUTS` = `1`.

## Owner steps: turning the widgets on

Do these once, in order. Steps 2 to 4 need a computer with the repository and Node.

1. **Wait for a green CI run on `main`** with this code in it, and **test in the simulator**
   ([below](#testing-in-the-simulator)). Neither needs a profile.

2. **Open a terminal in the app's folder and turn the flag on for this terminal:**

   ```bash
   cd apps/mobile
   export SIGHTROUTE_WIDGETS=1
   ```

   Without the flag EAS does not see the extension or the App Group.

3. **Set up the credentials for the App Store profile.**

   ```bash
   npx eas-cli@latest credentials -p ios
   ```

   Choose the **production** profile → log in to the Apple account when asked → **Build
   Credentials** → **All: Set up all the required credentials to build your project**. EAS goes
   through both targets, **Sightroute** and **Widgets**. It turns App Groups on for both App IDs
   and creates the group. Let it **reuse the existing Distribution Certificate** for both. For
   Sightroute, let it **create a new provisioning profile** (the old one has no App Group). For
   Widgets, **create a new provisioning profile**. (The menu wording is EAS's and may differ
   slightly between versions.)

4. **Repeat step 3 for the preview profile**, if you install preview builds on test phones.

5. **Check it in the Apple developer portal.**
   [developer.apple.com/account](https://developer.apple.com/account) → Certificates, Identifiers
   & Profiles → **Identifiers**: `app.sightroute` and `app.sightroute.Widgets` both show **App
   Groups** enabled with `group.app.sightroute`. If the group is missing from either, add it
   there (Identifiers → App Groups → +, then tick it on each App ID) and repeat step 3.

6. **Make a widgets build.** GitHub → Actions → **EAS build** → Run workflow → platform `ios`,
   profile `preview`, tick **widgets**. If it fails with a message about credentials for the
   target `Widgets`, or about the App Group entitlement, step 3 or 4 did not take for that
   profile: repeat it.

7. **Make an ordinary build too** (nothing ticked), to confirm the regenerated app profile still
   signs it.

8. **Test on the iPhone** from the widgets build: add each of the four sizes.

9. **Make it the default:** add the repository variable `SIGHTROUTE_WIDGETS` = `1`. Then mention
   the feature in the README and the store listing (`store/`).

## Testing in the simulator

On a Mac with Xcode 27.1 or later, from the repository root:

```bash
npm ci
cd apps/mobile
export EXPO_PUBLIC_RELAY_URL=…  EXPO_PUBLIC_RELAY_TOKEN=…   # for search and routing
export SIGHTROUTE_SHORTCUTS=1 SIGHTROUTE_WIDGETS=1
npx expo prebuild -p ios --clean
npx expo run:ios
```

The links can be tried without Siri or a widget, in any build:

```bash
xcrun simctl openurl booted sightroute://shortcut/privacy-home
xcrun simctl openurl booted sightroute://shortcut/privacy-work
xcrun simctl openurl booted sightroute://drive
xcrun simctl openurl booted sightroute://shortcut/cameras-nearby
```

Links and actions:

- [ ] With Home not set, the first link opens Search with the "Home isn’t set yet" message.
- [ ] Set Home (search, press and hold a result, Set as Home). The link now opens the route
      preview for Home with Privacy route on.
- [ ] Settings still shows "Privacy route by default" as it was.
- [ ] The same two checks for Work.
- [ ] A route link opens the preview with **Show routes** and plans nothing until it is tapped.
- [ ] The Drive link asks "Start Drive?"; Start Drive starts it, Not now opens the map. The
      cameras link shows the map centred on the phone.
- [ ] `sightroute://navigate?mode=drive` (Safari's address bar) opens the map, not Drive.
- [ ] Siri's and the Shortcuts app's actions skip both questions.
- [ ] Each link also works with the app closed first (swipe it away, then open the link).
- [ ] During a trip, the route links say a trip is already running and the trip carries on.
- [ ] Before onboarding is finished, a link shows onboarding, not a route.
- [ ] Shortcuts app → Sightroute lists the four actions; each runs and does the same as its link.
- [ ] On a phone: each of the four phrases works with Siri, from the Lock Screen too.

Widgets (press and hold the Home Screen → Edit → Add Widget → Sightroute):

- [ ] The gallery shows "Cameras near you" in small and medium, with a sample count of 12.
- [ ] A new widget, before the app has shown the map, says "Open Sightroute to count cameras
      near you".
- [ ] Open the app on the map with a location set (Features → Location → Apple): the widgets
      show the same number as the map's "cameras near you" line.
- [ ] Change the units in Settings: the caption changes to "within 1.6 km".
- [ ] Small widget: the label is Drive without Home, Privacy route home with it; a tap opens
      it, asking first (Start Drive?) or showing Show routes.
- [ ] Medium widget: each of the two links does its own thing; the age ("5 min") counts up.
- [ ] Lock Screen (press and hold the Lock Screen → Customize): circular and rectangular show
      the count and open Drive, asking first.
- [ ] Light and dark, and the largest text size: nothing is cut off or overlaps.
- [ ] With `SIGHTROUTE_LIVE_ACTIVITY=1` too: the Live Activity still appears during a trip
      ([live-activity.md](live-activity.md)).

## What is verified

| Checked                                                                                                                                                                 | How                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| What each link does: set and unset Home and Work, a running trip, an unknown action, a cold start                                                                       | Unit tests, including the real router                                     |
| The snapshot's contents, when it is written, and that a record with a position in it is refused                                                                         | Unit tests against a fake native module                                   |
| The Swift has exactly the fields, phrases, wording and links the TypeScript has                                                                                         | Unit tests that read the Swift                                            |
| With both flags off, the generated iOS project is unchanged; with only the Live Activity on, likewise                                                                   | `expo prebuild` output compared with the previous commit's, byte for byte |
| With the flags on: the extension target, its bundle ID, deployment target and App Group; the app's App Group and Info.plist key; the App Intents file in the app target | `expo prebuild` output inspected (on Linux)                               |
| EAS is told about the extension and its App Group                                                                                                                       | `expo config` shows it under `appExtensions`                              |

**Not verified.** Everything below waits for a Mac:

- **That any of the Swift compiles**, and that it passes `swift-format`. This covers the App
  Intents, the widget, and the two small pods, **which are in every iOS build even with the
  flags off**: a mistake in either pod would fail all iOS builds, not only flagged ones. The
  `ci.yml` iOS job on `main` will show it. Until that job is green, do not make a release build
  from this code.
- That a build with the Live Activity flag alone still compiles: its entry point moved to its own
  file, and CI no longer builds that target (it builds `Widgets`).
- That the Live Activity still works when the `Widgets` extension draws it (same Swift files, a
  different bundle).
- Anything on screen: the widget's layout in each size, on iOS 16 and on iOS 17 and later.
- That Siri recognises the phrases, and that an action reaches JavaScript when it starts the app
  from cold.
- Signing: the EAS credentials steps above, and App Store Connect accepting the build.

## Translation

The app is written in English and Spanish (`apps/mobile/src/i18n`, one `es/` file per English file).
The app's own messages for Siri and the widgets are in `src/i18n/shortcuts.ts` and
`src/i18n/widgets.ts`, with their Spanish in `src/i18n/es/`. The widget's captions and labels are
sent by the app with each snapshot, so they already follow the language in use, and a change of
language writes a new snapshot.

Some wording has to live in Swift, because iOS reads it without running the app. It is in one
place in each file, and is listed again under `native` in the two i18n files, where a test keeps
the English copies equal to the Swift. The Swift has not been translated, because this repository's
CI and the container it is developed in cannot compile Swift, and a broken `.strings` file or
`LocalizedStringResource` would only show up in an EAS build.

### Native strings to translate

Proposed Spanish (the same text is in `src/i18n/es/shortcuts.ts` and `src/i18n/es/widgets.ts`).

Siri and Shortcuts, `modules/shortcuts/app-target/SightrouteAppShortcuts.swift`. Add an
`AppShortcuts.strings` (phrases) and a `Localizable.strings` (titles) for `es` to the app target.
Every phrase must keep `${applicationName}` in it, as the English ones do:

| Action                | English title         | Spanish title               | Spanish phrases                                                                                                |
| --------------------- | --------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Privacy route home    | Privacy route home    | Ruta privada a casa         | Ruta privada a casa con ${applicationName}; Llévame a casa por una ruta privada con ${applicationName}         |
| Privacy route to work | Privacy route to work | Ruta privada al trabajo     | Ruta privada al trabajo con ${applicationName}; Llévame al trabajo por una ruta privada con ${applicationName} |
| Drive                 | Drive                 | Conducir                    | Conducir con ${applicationName}; Empezar a conducir con ${applicationName}                                     |
| Cameras nearby        | Show cameras near me  | Mostrar cámaras cerca de mí | Mostrar cámaras cerca de mí con ${applicationName}; Mostrar cámaras cercanas con ${applicationName}            |

The short titles in `AppShortcutsProvider` (`shortTitle:`) are the same four titles.

Widget, `modules/widgets/targets/Widgets/NearbyWidget.swift`, `WidgetStrings`. These are what the
widget shows before the app has written a snapshot, and its gallery entry. Add a
`Localizable.strings` for `es` to the widget extension:

| Key                  | English                                                                                      | Spanish                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `galleryName`        | Cameras near you                                                                             | Cámaras cerca de ti                                                                                                       |
| `galleryDescription` | Cameras within a mile when Sightroute was last open. One tap to Drive or Privacy route home. | Cámaras a menos de una milla la última vez que se abrió Sightroute. Un toque para Conducir o para la Ruta privada a casa. |
| `countCaption`       | cameras within 1 mile                                                                        | cámaras a menos de 1 milla                                                                                                |
| `noCount`            | Open Sightroute to count cameras near you                                                    | Abre Sightroute para contar las cámaras cerca de ti                                                                       |
| `routeHome`          | Privacy route home                                                                           | Ruta privada a casa                                                                                                       |
| `drive`              | Drive                                                                                        | Conducir                                                                                                                  |

Until then, Siri phrases and the widget gallery text stay in English on a Spanish phone, and the
widget's live text (the count and the two buttons) is in Spanish, because the app sends it.

Two more things stay in English on purpose: "Powered by Geoapify" and the OpenStreetMap credit
line, because their licenses and plans ask for those words as written.

The iOS location permission prompt is translated (`apps/mobile/locales/es.json`, through Expo's
`locales` setting, which writes `es.lproj/InfoPlist.strings`).

## Known limits

- The count is from the last time the app showed the map. The widget does not update by itself,
  because doing so would mean reading location in the background, which Sightroute does not do.
- "Within a mile" is fixed at 1 mile (1.6 km), the distance the map's own line uses.
- Siri understands the listed phrases, in English (Spanish once the native strings above are added). It does not take a destination ("route to the
  airport").
- The count follows the Map layers choice, like the map's own line: camera types the driver has
  hidden are not counted.
- Not on Android.
- A fork that changes the bundle ID must also change the App Group, in three places:
  `plugins/withWidgets.cjs`, `modules/widgets/targets/Widgets/Info.plist` and
  `modules/widgets/targets/Widgets/expo-target.config.json`. A test checks they agree.
