# CarPlay

Sightroute's CarPlay screen is the phone's core flow on the car's display: a map that follows the
car, destination search, a route preview with the fastest and the Privacy route, and turn-by-turn
guidance with camera warnings. It is the same app, the same stores and the same trip as on the
phone: a trip started on either display shows on both.

**Status:** the code is in the repository and compiles in CI. Build 1.0.0 (7) was built with the
CarPlay entitlement (`SIGHTROUTE_CARPLAY=1`) and accepted by App Store Connect on 2026-12-21, so
the entitlement is in the provisioning profile. The owner drove home with build 7 on CarPlay: the
map, guidance and buttons work, and what was wrong is listed in
[the feedback](feedback/1.0-testflight.md). The fixes, including new Swift, have not been on a car or
in the CarPlay simulator yet (see [What is verified](#what-is-verified)). The build flag is off by
default. Before submitting to the App Store, run the checks below.

Build 7 does not have what [Before setup on the phone](#before-setup-on-the-phone) describes: in it,
CarPlay works only after onboarding.

- [Apple's conditions](#apples-conditions)
- [What the driver sees](#what-the-driver-sees)
- [The speed limit sign](#the-speed-limit-sign)
- [Before setup on the phone](#before-setup-on-the-phone)
- [How it is built](#how-it-is-built)
- [The build flag](#the-build-flag)
- [Owner steps: turning CarPlay on](#owner-steps-turning-carplay-on)
- [Testing in the CarPlay simulator](#testing-in-the-carplay-simulator)
- [What is verified](#what-is-verified)
- [Known limits](#known-limits)

## Apple's conditions

The terms of the **CarPlay Navigation** entitlement (`com.apple.developer.carplay-maps`),
requested for `app.sightroute` ([the request](carplay-request.md)), shape the code:

- The CarPlay window may only draw a **map**. No buttons, banners, gauges, video or other UI:
  everything else is a CarPlay template. `CarPlayMap` draws the map, the map data credit and,
  during a trip, [the speed limit sign](#the-speed-limit-sign), which bends this rule. A test
  checks it has no buttons.
- Route guidance goes through `CPNavigationSession` and `CPManeuver`.
- No other CarPlay entitlement is combined with it. The config plugin adds this one only.

## What the driver sees

| Step        | CarPlay template                                  | Comes from                                                                                                                                                                                                                                        |
| ----------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map         | `CPMapTemplate` over the MapLibre map             | Same map style and camera layer as the phone, in the car's light or dark. Map buttons: zoom in, zoom out, recenter, pan                                                                                                                           |
| Destination | `CPSearchTemplate`; `CPListTemplate` for "Places" | `searchPlaces` (the relay's autocomplete and search, as on the phone); Home, Work and recent searches from the `usePlaces` store. Nothing new is stored                                                                                           |
| Preview     | `CPTrip` with one `CPRouteChoice` per route       | `planTrip` → core's `planRoutes`, with the Privacy route, "also avoid speed & red-light cameras" and Route options (avoid tolls, highways, ferries) settings set on the phone. Text from the phone's route card: "Avoids 3 of 4 cameras · +2 min" |
| Navigate    | `CPNavigationSession`, `CPManeuver`, estimates    | The phone's navigation session: progress, voice guidance, rerouting, arrival                                                                                                                                                                      |
| Cameras     | `CPNavigationAlert`                               | The phone's alert engine, same wording as the spoken line ("License plate camera ahead, 500 ft"); the chime and voice play as usual                                                                                                               |

The voice and chimes play through `modules/trip-audio`, with the audio session Apple's CarPlay
Developer Guide ("Voice prompts") requires: playback, voice prompt mode, ducking other audio, active
only while something plays. In the car they use the voice prompt volume, which many cars keep apart
from the music volume: turn the knob while a line is spoken (Settings → Alerts → "Test voice").
Nothing plays during a phone call.

During a trip the map follows the car with the phone's follow zoom (wider at speed, closer as a
turn comes up; whole steps only with Reduce Motion), plus the zoom buttons, and draws the vehicle
marker chosen on the phone. Share and the trip summary are phone-only.

During a trip the bar buttons are **End** and **Mute**.

- **Guidance panel color.** The turn banner's navy (`colors.*.banner`, for the car's light or dark),
  sent with `setGuidanceColor` and set as `CPMapTemplate.guidanceBackgroundColor` and each
  `CPManeuver.cardBackgroundColor`. Build 7 set neither, and iOS's own choice was a bright red.
  CarPlay picks the text color to match (white on it is over 15:1), and ignores a background it
  finds too low in contrast.
- **Arrival.** CarPlay takes a time left and adds it to the clock. `tripTimes` gives both displays, and
  the Lock Screen's Live Activity, the same arrival minute and the same minutes left.
- **Credit and sign.** Placed in the safe area, less the column of map buttons at the side
  `CPWindow.mapButtonSafeAreaLayoutGuide` gives (sent as `clearArea`). The view's own safe area leaves
  out the panels and bars, but not the map buttons.

## The speed limit sign

During a trip the phone's sign and current speed are drawn at the bottom left of the clear part of the
map, above the credit: same data (`TripView.speed`), "Speed limit" setting and speeding threshold, in
the car's light or dark. No known limit, no sign. `carSpeedSign` in `carplay/mapLayout.ts` picks the
phone's size, a smaller one, the speed under the sign, or the limit alone, so that it never reaches
the car marker or a panel.

**A review risk.** Apple's CarPlay guide (2026-10-13) says the base view "must be used exclusively to
draw a map" and must not hold "overlays, or user interface elements". It has no template for a speed
limit: `CPRouteInformation` and `CPManeuver` have no such field, and the only official mention is a map
in the **instrument cluster** (`CPInstrumentClusterController.speedLimitSetting` says whether the car
wants one drawn there), which Sightroute doesn't have. If App Review objects, remove the
`SpeedLimitSign` from `CarPlayMap.tsx`; nothing else depends on it.

## Before setup on the phone

Apple's CarPlay guide (2026-10-13): "All CarPlay flows must be possible without interacting with
iPhone", and messages "must not include wording that asks people to manipulate their iPhone". So
CarPlay does not wait for onboarding. The map with cameras, search, route choice, guidance (spoken
too) and camera alerts run on the default settings: Privacy route on, all camera types, sound and
voice on, miles. Nothing in the car marks onboarding as done: the phone shows it the next time the
app is opened there, also during a trip started in the car, and then opens that trip.

Onboarding sets no setting except "done", and has no line a driver must see: its three cards (the
cameras come from OpenStreetMap, what a Privacy route is, privacy) can be skipped, and it has no
safety text. The map credits OpenStreetMap in the car too. So the car shows no notice of its own
for it. The one step onboarding can't skip is location, and iOS shows the purpose text, with what
is sent where, in the system prompt itself.

**Location**, in the car, onboarded or not:

| Access        | What the car does                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Granted       | The map follows the car. No notice                                                                                                                                                               |
| Not asked yet | Asks iOS for it when the car connects, and again when a place is picked. iOS shows its prompt on the phone. The car says once that location access is needed for routes and alerts; OK closes it |
| Denied        | Never asks. The car says once per run of the app that location is off, and what still works                                                                                                      |

Without location the map shows the country with camera counts, and zoom and pan work down to a
street. Search works, without favoring places nearby. Picking a place says that a route can't be
planned and shows the place and the cameras around it. The app never waits for an answer to the
prompt; it looks again every 5 seconds, and once location is granted it closes the notice and the
map follows the car. If location is allowed but there is no position, it says that instead.
The code is `checkLocation` in `carplay/controller.ts` and `nav/locationRequest.ts`.

## How it is built

```
CarPlay scene (native)                         JavaScript (one runtime, shared with the phone UI)
──────────────────────                         ──────────────────────────────────────────────────
CarPlaySceneDelegate   ── starts ──▶  second React Native surface "SightrouteCarPlay"
  (app target)                           └ CarPlayRoot: CarPlayMap (+ CarTripHost for a car trip)
CarPlayCoordinator     ◀─ commands ──  carplay/controller.ts ──▶ searchPlaces, planTrip,
  (templates, delegates) ── events ──▶                           useTrip, useSettings, usePlaces
                                                               ◀─▶ nav/tripHub (the running trip)
                                                                     ▲
                                              phone trip screen ─────┘ (hosts or shows the same trip)
```

- **Local Expo module** `apps/mobile/modules/carplay` (pod `SightrouteCarPlay`), not
  `react-native-carplay`: that library's last release line predates the New Architecture and
  scene-based app delegates, and Sightroute needs only the navigation templates. The module is
  thin: `CarPlayCoordinator.swift` builds templates from plain dictionaries and reports taps as
  events; `CarPlayModule.swift` exposes it to JavaScript. All behaviour is TypeScript and tested.
- **Scene delegate** `modules/carplay/app-target/CarPlaySceneDelegate.swift` is copied into the
  app target by the config plugin, because only there can Swift reach the app delegate's React
  Native factory. When the car connects it creates a second Fabric surface on the same React host
  and puts it in the CarPlay window.
- **Cold start.** When the car launches the app, the phone scene may never connect, so expo-router
  and every screen under `src/app` never run. `apps/mobile/index.ts` (the app's entry) therefore
  calls `registerCarPlay()` when the bundle loads: it registers the surface, the trip location
  task and the camera data, and starts the controller. The controller asks the native side for
  its state instead of waiting for a connect event, since the car is connected before JavaScript
  has loaded.
- **The map** is the JavaScript MapLibre components (`RouteLayer`, `CameraLayer`), so the map,
  style and layers are the phone's. It cannot be touched on CarPlay; zoom, pan and recenter come
  from template buttons through `carplay/uiStore.ts`. MapLibre draws layers in the order they were
  added, so every layer is mounted from the start, the marker last: one added when a trip begins
  would cover it.
- **Live movement** (`src/nav/useLiveMap.ts`, both maps). Fixes come about once a second.
  `nav/motion.ts` works out where the car is for each frame, and the marker, the start of the route
  line and the camera are set together from that, without a React render. Guidance, alerts and
  rerouting use the fixes only. The clock stops while the car stands still, while CarPlay is disconnected
  and, for the phone's map, while the app is in the background. If the clock gives no frames, the map
  falls back to one step per fix, as before.
- **CarPlay's own frame clock.** JavaScript's `requestAnimationFrame` and short timers run on the
  phone's display, which stops with the phone locked. The coordinator therefore sends `onFrame` from a
  `CADisplayLink` of the car's screen, only while the map asks for it (`carplay/carFrameClock.ts`) and
  CarPlay shows Sightroute.
- **One trip, two displays** (`src/nav/tripHub.ts`). A trip has one host that runs
  `useTripSession` (location, guidance, rerouting, alerts, voice) and publishes it to the hub:
  - started on the phone → the phone's trip screen hosts; CarPlay shows guidance from the hub;
  - started in the car → `CarTripHost` in the CarPlay surface hosts (it works with no phone
    screen); the phone opens `/navigate?mode=carplay`, which shows the hub's trip.

  **End** on either display calls the same `nav.end()`. Starting a new trip on the phone replaces
  a trip the car was hosting. There is never a second location stream or a second voice.

- **Pure logic** has unit tests: maneuver symbols and guidance payloads
  (`carplay/maneuvers.ts`, core's `upcomingManeuvers` and `displayDistance`), route summaries
  (`carplay/summaries.ts`), alert text (`carplay/alerts.ts`), pan math (`carplay/mapMoves.ts`),
  the controller and state sync (`tests/carplayController.test.ts`, `tests/carTrip.test.tsx`),
  and the config plugin.

## The build flag

`SIGHTROUTE_CARPLAY=1` in the environment of `expo prebuild` / `eas build` applies
`plugins/withCarPlay.cjs`, which adds, together:

1. the `com.apple.developer.carplay-maps` entitlement,
2. the CarPlay scene in `Info.plist` (and `UIApplicationSupportsMultipleScenes`),
3. `CarPlaySceneDelegate.swift` in the app target.

Without the flag (the default) none of the three is in the build: the app has no CarPlay scene,
iOS never offers it to the car, and it signs with a profile that lacks the entitlement. The
CarPlay module's code is always compiled in, and its native module links into every iOS build,
so the app also checks the flag itself: app.config.ts puts it in `extra.carplay`, and
`src/carplay/register.ts` starts nothing unless that is `true`.

**Why off by default:** a build with the entitlement fails to sign with a provisioning profile
that does not include it. The production profile has included it since build 1.0.0 (7); a fork, or
another EAS profile, may not.

Where to set it:

- **GitHub Actions → EAS build**: tick **carplay** for one run, or set the repository variable
  `SIGHTROUTE_CARPLAY` to `1` to make every iOS build a CarPlay build.
- **Locally**: `SIGHTROUTE_CARPLAY=1 npx expo prebuild -p ios --clean`.
- **CI** (`ci.yml`) always prebuilds the iOS simulator build with the flag on, so the CarPlay
  Swift is compiled on every run on `main`.

## Owner steps: turning CarPlay on

Do these once, in order. Steps 1 to 3 are done for the production profile: build 1.0.0 (7) was signed
with the entitlement and accepted on 2026-12-21.

1. **Enable the capability on the App ID.** [developer.apple.com/account](https://developer.apple.com/account)
   → Certificates, Identifiers & Profiles → Identifiers → `app.sightroute` → **Additional
   Capabilities** tab → tick **CarPlay Navigation App** → Save. (The tab lists it only after
   Apple's approval.)
2. **Regenerate the provisioning profiles.** Changing capabilities invalidates the existing
   ones, and EAS cannot do this unattended. On any computer with the repository:

   ```bash
   cd apps/mobile
   npx eas-cli@latest credentials -p ios
   ```

   Choose the **production** profile → log in to the Apple account → **Build Credentials** →
   set up the **Provisioning Profile** again (remove the current one, then let EAS create a new
   one; keep the Distribution Certificate). Repeat for the **preview** profile if you install
   preview builds on test phones.

3. **Check the new profile.** In the developer portal → Profiles → open the new profile: its
   "Enabled Capabilities" must list CarPlay Navigation.
4. **Test in the simulator** on the Mac ([below](#testing-in-the-carplay-simulator)). This needs
   no profile and can be done before steps 1–3.
5. **Make a CarPlay build.** GitHub → Actions → **EAS build** → Run workflow → platform `ios`,
   profile `preview` (or `production`), tick **carplay**. If signing fails with "provisioning
   profile doesn't include the com.apple.developer.carplay-maps entitlement", step 2 did not take:
   repeat it.
6. **Test in a car** (or with a CarPlay head unit) from that build.
7. **Make it the default:** repository → Settings → Secrets and variables → Actions → Variables →
   add `SIGHTROUTE_CARPLAY` = `1`. The store listing and review notes (`store/`) already
   mention CarPlay: remove that text if a build you submit leaves it out or it fails the checks.

## Testing in the CarPlay simulator

On a Mac with Xcode 27.1 or later, from the repository root:

```bash
npm ci
cd apps/mobile
export EXPO_PUBLIC_RELAY_URL=…  EXPO_PUBLIC_RELAY_TOKEN=…   # for search and routing
SIGHTROUTE_CARPLAY=1 npx expo prebuild -p ios --clean
SIGHTROUTE_CARPLAY=1 npx expo run:ios
```

Then, in the Simulator app:

1. **I/O → External Displays → CarPlay.** A CarPlay window opens; Sightroute is on its home
   screen.
2. **Features → Location → Freeway Drive** (or City Run) to move the car.
3. For the main checks, allow location "While Using". Do the first-run checks before that, on a
   fresh install (delete the app from the simulated iPhone to repeat them).

What to check:

- [ ] The map appears, in the car's appearance, follows the car, and shows cameras.
- [ ] Zoom in, zoom out, pan (the arrows) and recenter work.
- [ ] **Search**: typing gives suggestions; picking one shows the trip preview.
- [ ] **Places** lists Home, Work and recents saved on the phone.
- [ ] The preview offers the routes with the phone's wording; the route lines are on the map;
      selecting another route highlights it; **Cancel** returns to the map.
- [ ] **Go** starts guidance: maneuver panel, distance counting down, arrival estimate; voice
      guidance plays.
- [ ] The guidance panel is navy in light and in dark, not red, with white text.
- [ ] The car moves smoothly, also **with the phone locked**, stays above the route line, and stops
      where it should at a light. The line behind it is gone, with no gap or flicker ahead.
- [ ] The arrival time and minutes left are the phone's.
- [ ] The speed limit sign shows on roads with a known limit, clear of panels, buttons, credit and
      the car marker, on the smallest and widest simulator displays and in light and dark. The whole
      credit can be read.
- [ ] The phone shows the same trip. **End** on either display ends both.
- [ ] Start a trip on the phone instead: CarPlay shows its guidance.
- [ ] Leaving the route shows "Rerouting…", then new maneuvers.
- [ ] Approaching a camera shows a banner on CarPlay, with the chime and spoken line.
- [ ] Arriving ends guidance and returns to the map.
- [ ] **Cold start:** quit the app on the phone (swipe it away), then open Sightroute from the
      CarPlay home screen. The map, search and a full trip must work without opening the phone
      app.
- [ ] **First run:** delete and reinstall the app, don't open it on the phone, connect CarPlay and
      open Sightroute there. The map and its buttons work at once. The location notice shows once,
      and OK closes it. Note where and when iOS shows its location prompt: phone unlocked, and
      phone locked.
- [ ] First run, prompt left unanswered: search works; picking a place shows the notice and the
      place on the map. Zoom goes from the country down to a street, with camera counts.
- [ ] First run, prompt allowed: the notice closes, the map moves to the car, and a full trip with
      voice works. Then open the app on the phone: onboarding is still there, and finishing it opens
      the running trip.
- [ ] First run, prompt denied: the same as unanswered, and a reconnect doesn't repeat the notice.
- [ ] Disconnect CarPlay during a trip (close the CarPlay window): the trip continues on the
      phone. Reconnect: guidance returns.

## What is verified

| Checked                                                                                  | How                                                                                                               |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| The Swift module and scene delegate compile against the iOS 27.1 SDK                     | `ci.yml` iOS simulator build with the flag on                                                                     |
| The plugin's entitlement, Info.plist scenes and Xcode project changes                    | `expo prebuild` output inspected; plugin unit tests                                                               |
| Search, planning, previews, guidance, alerts, reroute, end, arrival, reconnect           | Controller tests against a fake native module                                                                     |
| Before onboarding: search, routes, guidance, voice, camera alert; onboarding left undone | `tests/carplayController.test.ts`, `tests/carTrip.test.tsx`, `tests/layout.test.tsx`                              |
| Location granted, denied, not asked, never answered; no wording about the phone          | `tests/carplayController.test.ts`, `tests/navLocationRequest.test.ts`                                             |
| Marker, route line and camera between fixes; panel color; sign and credit placement      | `tests/navMotion.test.ts`, `tests/navLiveMap.test.ts`, `tests/navRouteTrack.test.ts`, `tests/carplayMap.test.tsx` |
| Signing with the entitlement                                                             | Build 1.0.0 (7), accepted by App Store Connect on 2026-12-21                                                      |
| One trip on both displays, hosted from either; phone takes over; location always stops   | `tests/carTrip.test.tsx`, rendering the real screens and CarPlay root                                             |

**Not verified** (needs the Mac, then a car):

- What changed on screen after build 7: the panel's color, live movement and its frame clock, the
  shortened route line, the credit and the speed limit sign; and light/dark switching.
- The second React Native surface on the shared runtime, including cold start from the car and
  the splash screen staying out of the CarPlay window.
- Location updates when the app was launched by the car with the phone locked ("While Using"
  permission is expected to cover an active CarPlay navigation app).
- Voice guidance and chimes routed to the car's speakers.
- The iOS location prompt when only the CarPlay scene is active: whether it appears on the phone,
  and when the phone is locked. Apple's CarPlay guide doesn't say.
- `extra.carplay` being readable when the car cold-starts the app (it gates `registerCarPlay`;
  if it were missing, CarPlay would stay off).

## Known limits

- No "Finding routes…" indicator between picking a place and the preview.
- Drive mode cannot be started from CarPlay (a Drive session started on the phone does show its
  camera warnings there).
- The Privacy route switch is not on CarPlay: planning uses the phone's "Privacy route by
  default" setting.
- Home and Work are set on the phone.
- Trips with stops are planned on the phone only. A trip started in the car has a single
  destination (picking a place in the car starts a new trip without stops). A trip with stops
  started on the phone does show in the car: its numbered stop markers on the map, each stop's
  arrival titled "Stop: <name>" in the guidance panel, and one `CPNavigationSession` that carries
  on through each stop and finishes only at the destination. The trip's estimates count to the
  destination, not to the next stop.
- When the car hosts the trip, the phone leaves its trip screen on arrival without the "You've
  arrived" sheet.
- Without enough room for both, the car shows the speed limit without the current speed.
- While CarPlay is in use, iOS counts the app as on screen even if the phone shows another app, so a
  phone trip map left open keeps being updated.
- Android Auto is a separate project (see [carplay-request.md](carplay-request.md)).
