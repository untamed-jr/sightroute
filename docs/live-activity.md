# Live Activity

While a trip is running, Sightroute shows it outside the app, as an iOS **Live Activity**: on the
Lock Screen and, on phones that have one, in the Dynamic Island.

- the next maneuver: an arrow, a short instruction and the distance to it;
- the arrival time and the driving time left;
- a one-line camera warning while a camera is near, such as "Plate reader in 0.3 mi".

Everything is drawn with system fonts, colours and SF Symbols. Updates are **local only**: the app
running on the phone updates the activity. There is no push token and no push server, so the
feature sends nothing anywhere.

**Status:** the code is in the repository and compiles in CI, including the widget extension. It
is **off by default** and has not run on a device or in the simulator yet (see
[What is verified](#what-is-verified)). It ships once EAS has a provisioning profile for the
extension and the checks below pass on a Mac.

- [What the driver sees](#what-the-driver-sees)
- [How it is built](#how-it-is-built)
- [When it starts, updates and ends](#when-it-starts-updates-and-ends)
- [The build flag](#the-build-flag)
- [Signing: what the extension needs](#signing-what-the-extension-needs)
- [Owner steps: turning the Live Activity on](#owner-steps-turning-the-live-activity-on)
- [Testing in the simulator](#testing-in-the-simulator)
- [What is verified](#what-is-verified)
- [Known limits](#known-limits)

## What the driver sees

| Where                        | Content                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Lock Screen (and the banner) | Arrow and distance, the instruction, arrival time and time left; under them the camera warning                |
| Dynamic Island, expanded     | The same four parts: arrow and distance, instruction, arrival, camera warning                                 |
| Dynamic Island, compact      | The arrow and the distance to the turn. While a camera is near: the camera symbol and its distance, in orange |
| Dynamic Island, minimal      | The arrow, or the camera symbol while a camera is near                                                        |

In Drive mode there is no route, so the activity shows "Drive mode" and camera warnings. While
rerouting it says "Rerouting…". On arrival it shows "You've arrived" for two minutes.

The destination's name is never shown: the Lock Screen can be read by anyone holding the phone.

**Settings → Display → Show trip on Lock Screen** turns it off. It is on by default, stored on the
phone like every other setting, and only offered in builds that have the Live Activity. iOS has
its own switch too (Settings app → Sightroute → Live Activities); both must be on.

## How it is built

- **Local Expo module** `apps/mobile/modules/live-activity` (pod `SightrouteLiveActivity`): three
  commands, `start`, `update` and `end`, over ActivityKit. It is always compiled in and does
  nothing unless the build declares `NSSupportsLiveActivities`.
- **Widget extension** `modules/live-activity/targets/LiveActivity`: SwiftUI views for the Lock
  Screen and the Dynamic Island. A Live Activity's interface cannot live in the app itself; iOS
  runs it from a widget extension, which is a second bundle inside the app.
- **Config plugin** `apps/mobile/plugins/withLiveActivity.cjs` adds `NSSupportsLiveActivities` to
  Info.plist and generates the extension target during `expo prebuild`.
- **All decisions are TypeScript** in `apps/mobile/src/liveActivity`, with unit tests:
  - `content.ts` turns the trip into what to show, with the driver's units and wording;
  - `throttle.ts` decides whether a change is worth an update;
  - `session.ts` keeps the native calls in order and owns the lifecycle;
  - `useTripLiveActivity.ts` is called from `useTripSession`, so it runs for whichever display
    hosts the trip: the phone's trip screen, or CarPlay.
- `SightrouteTripAttributes.swift` describes the activity's data. ActivityKit matches the app's
  activity to the extension's views by that type, so the same file is in both the pod and the
  extension, and a test fails if the copies differ.
- **With the widgets on as well** (`SIGHTROUTE_WIDGETS=1`), a build has one widget extension, not
  two: `Widgets` (`app.sightroute.Widgets`) draws the Live Activity too, from identical copies of
  `TripLiveActivity.swift` and `SightrouteTripAttributes.swift`, and the `LiveActivity` target
  described here is not in the build. See
  [shortcuts-and-widgets.md](shortcuts-and-widgets.md#one-widget-extension-not-two).

### Why `@bacons/apple-targets` generates the target

Three ways to get a widget extension out of `expo prebuild` were compared:

| Option                               | Verdict                                                                                                                                                                                                                                |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@bacons/apple-targets` 5.0 (chosen) | Maintained by a member of the Expo team, supports Expo SDK 53 and later. Generates the target, embeds it in the app, keeps its version in step with the app's, and declares it to EAS for signing. The Swift stays in this repository. |
| `expo-widgets` (Expo's own)          | Writes the interface in JavaScript, but it requires an App Group, which is a new entitlement on the **app** and so a new profile for the app too. It also ships push-token code that Sightroute must not use.                          |
| A hand-written plugin                | Would have to create the target, its build phases and the embed step in the Xcode project file by hand, and keep doing so as Xcode's project format changes. The most code and the easiest to get subtly wrong.                        |

The library is a development dependency used only during prebuild. Its own small native module
(shared storage for widgets, which Sightroute does not need) is kept out of the app with
`expo.autolinking.exclude` in `apps/mobile/package.json`.

## When it starts, updates and ends

**Start:** when a trip or Drive mode starts, if the setting is on. Any activity still showing
(the previous trip's arrival) is replaced, so there is never more than one.

**Updates** are sent only when the driver would see a difference:

| Change                                                                 | Sent                                  |
| ---------------------------------------------------------------------- | ------------------------------------- |
| The maneuver changes (a new arrow or instruction, rerouting, arriving) | At once                               |
| A camera warning starts or ends                                        | At once                               |
| A rounded distance changes ("0.3 mi" → "0.2 mi"), also the warning's   | At most once every 4 seconds          |
| The arrival minute or the minutes left change                          | At most once every 4 seconds          |
| Nothing changed                                                        | Once a minute, as a heartbeat (below) |

Distances are the rounded ones the trip screen prints, and the arrival time is rounded to the
minute, so most location fixes change nothing and send nothing.

**End:**

| What happens                                 | The activity                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Arrival                                      | Shows "You've arrived", then iOS removes it after 2 minutes (dismissal policy `.after`)          |
| The driver ends the trip, or the trip fails  | Removed at once (dismissal policy `.immediate`)                                                  |
| The setting is turned off during a trip      | Removed at once; turning it back on starts a new one                                             |
| The app is swiped away during a trip         | Removed at once, from `applicationWillTerminate` (a trip keeps the app running, so iOS calls it) |
| The app is killed without notice, or crashes | See below                                                                                        |

**If the app dies without notice** nothing can end the activity, so every update carries a
**stale date** 3 minutes ahead. The once-a-minute heartbeat keeps pushing it on while the trip is
alive. When updates stop, iOS marks the activity stale after 3 minutes and it dims and shows
"Open Sightroute to continue" in place of guidance that is no longer true. The next time the
app starts it removes any activity left over, and iOS itself removes one after 8 hours at most.

## The build flag

`SIGHTROUTE_LIVE_ACTIVITY=1` in the environment of `expo prebuild` / `eas build` applies
`plugins/withLiveActivity.cjs` and `plugins/withExtensionTargets.cjs`, which add, together:

1. `NSSupportsLiveActivities` in the app's `Info.plist`,
2. the `LiveActivity` widget extension target (`app.sightroute.LiveActivity`), embedded in the app,
3. the extension's entry in `extra.eas.build.experimental.ios.appExtensions`, which is how EAS
   learns there is a second bundle to sign.

Without the flag (the default) none of the three is in the build. The generated iOS and Android
projects are byte-for-byte what they were before this feature, the app has one target, and the
Settings switch is hidden. The module's Swift is compiled in but nothing calls it.

**Why off by default:** a build with the extension fails to sign until EAS has a provisioning
profile for `app.sightroute.LiveActivity`, and it has none yet.

The flag is independent of `SIGHTROUTE_CARPLAY`; a build can have either, both or neither.

Where to set it:

- **GitHub Actions → EAS build**: tick **live_activity** for one run, or set the repository
  variable `SIGHTROUTE_LIVE_ACTIVITY` to `1` to make every iOS build include it.
- **Locally**: `SIGHTROUTE_LIVE_ACTIVITY=1 npx expo prebuild -p ios --clean`.
- **CI** (`ci.yml`) always prebuilds the iOS simulator build with the flag on, and fails if the
  extension was not compiled. Since the widgets were added CI turns their flag on too, so the
  extension it compiles is `Widgets`: the same two Live Activity files, in the other bundle. The
  `LiveActivity` target's only file of its own is the three-line `LiveActivityBundle.swift`.

Android is not affected by the flag in any way: the module and the plugin are iOS only.

## Signing: what the extension needs

- **Its own bundle ID**, `app.sightroute.LiveActivity`. It must start with the app's bundle ID.
- **Its own App ID** in the Apple developer account, and **its own provisioning profile** for
  each kind of build (App Store, and ad hoc if preview builds are installed on test phones).
- The **same distribution certificate** as the app.
- **No capability and no entitlement.** A Live Activity updated only from the app needs none:
  no App Group (the app passes the content through ActivityKit), no push notifications. So the
  **app's own App ID and profile do not change** and need not be regenerated.

EAS does all of it from one interactive command: it reads the extension from the app config,
registers the App ID with Apple, creates the profile and stores it next to the app's. Nothing
has to be created by hand in the Apple developer portal. The builds in GitHub Actions run
non-interactively and can only _use_ credentials, which is why the command has to be run once
by a person.

## Owner steps: turning the Live Activity on

Do these once, in order. Steps 1 to 3 need a computer with the repository and Node; step 5 needs
the Mac.

1. **Open a terminal in the app's folder and turn the flag on for this terminal:**

   ```bash
   cd apps/mobile
   export SIGHTROUTE_LIVE_ACTIVITY=1
   ```

   Without the flag EAS does not see the extension and would only show the app.

2. **Create the extension's App Store profile.**

   ```bash
   npx eas-cli@latest credentials -p ios
   ```

   Choose the **production** profile → log in to the Apple account when asked → **Build
   Credentials** → **All: Set up all the required credentials to build your project**. EAS goes
   through both targets, **Sightroute** and **LiveActivity**. For Sightroute everything already
   exists: keep it. For LiveActivity let it **reuse the existing Distribution Certificate** and
   **create a new provisioning profile**. (The menu wording is EAS's and may differ slightly
   between versions; the aim is a profile for the `LiveActivity` target.)

3. **Repeat step 2 for the preview profile**, if you install preview builds on test phones.

4. **Check it in the Apple developer portal** (optional).
   [developer.apple.com/account](https://developer.apple.com/account) → Certificates, Identifiers
   & Profiles → **Identifiers** now lists `app.sightroute.LiveActivity`, and **Profiles** lists a
   new profile for it. No capability needs ticking on it.

5. **Test in the simulator** on the Mac ([below](#testing-in-the-simulator)). This needs no
   profile and can be done before steps 1 to 4.

6. **Make a Live Activity build.** GitHub → Actions → **EAS build** → Run workflow → platform
   `ios`, profile `preview` (or `production`), tick **live_activity**. If it fails with a message
   that credentials for the target `LiveActivity` are not set up, step 2 or 3 did not take for
   that profile: repeat it.

7. **Test on the iPhone** from that build: start a trip, lock the phone.

8. **Make it the default:** repository → Settings → Secrets and variables → Actions → Variables →
   add `SIGHTROUTE_LIVE_ACTIVITY` = `1`. Then move the feature out of "coming in a later update"
   in the README and mention it in the store listing (`store/`).

## Testing in the simulator

On a Mac with Xcode 27.1 or later, from the repository root:

```bash
npm ci
cd apps/mobile
export EXPO_PUBLIC_RELAY_URL=…  EXPO_PUBLIC_RELAY_TOKEN=…   # for search and routing
SIGHTROUTE_LIVE_ACTIVITY=1 npx expo prebuild -p ios --clean
SIGHTROUTE_LIVE_ACTIVITY=1 npx expo run:ios
```

Use an iPhone simulator with a Dynamic Island (any current iPhone). Then:

1. Finish onboarding and allow location "While Using".
2. **Features → Location → Freeway Drive** (or City Run) to move the phone.
3. Start a trip (or Drive mode).
4. **Device → Lock** (⌘L) to see the Lock Screen; **Device → Home** to see the Dynamic Island.
   Press and hold the island to expand it.

What to check:

- [ ] The activity appears when the trip starts, on the Lock Screen and in the Dynamic Island.
- [ ] The arrow, instruction and distance match the trip screen, and the distance counts down.
- [ ] The arrival time and time left match the trip bar.
- [ ] Approaching a camera adds the orange warning line; the compact island switches to the
      camera symbol and its distance. Passing the camera removes it.
- [ ] Leaving the route shows "Rerouting…", then the new maneuver.
- [ ] Text fits: long street names end in "…", nothing overlaps, light and dark both read well.
- [ ] **End** removes the activity at once.
- [ ] Arriving shows "You've arrived"; it disappears by itself after about 2 minutes.
- [ ] Settings → Display → **Show trip on Lock Screen** off during a trip removes it; on brings
      it back.
- [ ] Swipe the app away during a trip: the activity disappears.
- [ ] Stop the app from Xcode during a trip (a kill without notice): after 3 minutes the
      activity dims and says "Open Sightroute to continue". Open the app: it disappears.
- [ ] Wait at a standstill for 5 minutes during a trip: the activity does **not** dim.
- [ ] With CarPlay as well (`SIGHTROUTE_CARPLAY=1` too): a trip started in the car shows the
      activity once the phone app is open.
- [ ] Settings app → Sightroute → Live Activities off: no activity, and the trip is otherwise
      unaffected.

## What is verified

| Checked                                                                                                                                                                                                                             | How                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| The module and the Live Activity's views compile against the iOS 27.1 SDK and an extension is embedded (since the widgets were added, inside the `Widgets` extension; the `LiveActivity` target itself is no longer compiled in CI) | `ci.yml` iOS simulator build with the flag on                   |
| The Swift passes `swift-format` with the repository's rules                                                                                                                                                                         | `ci.yml`                                                        |
| With the flag off, the generated iOS and Android projects are unchanged                                                                                                                                                             | `expo prebuild` output compared before and after, byte for byte |
| With the flag on: the extension target, its bundle ID, deployment target, version, no entitlements; the CarPlay plugin still applies beside it                                                                                      | `expo prebuild` output inspected                                |
| EAS is told about the extension                                                                                                                                                                                                     | `expo config` shows it under `appExtensions`                    |
| Content, throttling, heartbeat, start/update/end order, arrival, the setting, retry                                                                                                                                                 | Unit tests against a fake native module                         |
| The two copies of the activity's data type are identical; Swift has every field JavaScript sends                                                                                                                                    | Unit tests                                                      |

**Not verified** (needs the Mac, then the iPhone):

- That the `LiveActivity` target still builds on its own (a build with the Live Activity flag and
  without the widgets flag) since its entry point moved to `LiveActivityBundle.swift`. Its
  generated project is unchanged, but CI now compiles the `Widgets` extension instead.
- Anything on screen: layout, truncation, colours, the Dynamic Island's sizes.
- That ActivityKit accepts the request and the updates at this rate while the app is in the
  background during a trip.
- That swiping the app away reaches `applicationWillTerminate` in time to remove the activity.
- The stale state after a kill, and the cleanup on the next start.
- Signing: the EAS credentials steps above, and App Store Connect accepting the build with the
  extension inside. Its version is generated to match the app's; whether EAS's automatic build
  number reaches the extension as well has not been checked (a mismatch is an App Store Connect
  warning, not a rejection).

## Known limits

- iOS only starts a Live Activity while the app is in the foreground. A trip started from
  CarPlay with the phone locked has no activity until the driver opens the app; the app then
  asks again within 15 seconds.
- No controls on the activity (no "End" button): tapping it opens the app.
- Not on Android. Android's ongoing trip notification is a separate piece of work.
- The activity's wording is English only, like the rest of the app.
