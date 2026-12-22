# Screenshots and store graphics

Sizes were checked on 2026-12-18 against Apple's
[screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
and Google's [preview assets guide](https://support.google.com/googleplay/android-developer/answer/9866151).

## What to make

### App Store (iPhone)

Apple groups iPhones by display type instead of by inch size. App Store Connect scales larger
screenshots down for groups you skip, so two sets cover everything, plus the iPhone Duo set.

| Set                                         | Accepted portrait sizes (px)            | Simulator to use                      | Status                                                                                                                                                                        |
| ------------------------------------------- | --------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dynamic Island, large display ("6.9-inch")  | 1320 × 2868, 1290 × 2796 or 1260 × 2736 | iPhone 18 Pro Max                     | Recommended: the sharpest set, scaled down for older large phones.                                                                                                            |
| Dynamic Island, medium display ("6.3-inch") | 1206 × 2622 or 1179 × 2556              | iPhone 18 Pro                         | **Required**: Apple's page says "At least one screenshot for iPhone with Dynamic Island (medium display)".                                                                    |
| iPhone Duo, outer display                   | 1398 × 2034                             | iPhone Duo (iOS 27.1 runtime), folded | Optional now. Apple: "Starting in April 2027, screenshots will be required for any app using the iOS 27.1 SDK or later." Supplying them adds the "Made for iPhone Duo" badge. |
| iPhone Duo, inner display                   | 2007 × 2853                             | iPhone Duo, unfolded                  | Same as above.                                                                                                                                                                |

Up to 10 screenshots per set, PNG or JPEG, **no transparency**. Sightroute is iPhone-only
(`supportsTablet: false`), so no iPad screenshots are needed.

### Google Play

| Asset                                    | Spec                                                                                                                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App icon                                 | 512 × 512, 32-bit PNG with alpha, up to 1024 KB                                                                                                                          |
| Feature graphic                          | **1024 × 500**, JPEG or 24-bit PNG, no alpha. Logo and one line ("Know the cameras on your drive"), no screenshots of text-heavy UI, nothing important near the edges.   |
| Phone screenshots                        | 2 to 8. Each side 320 to 3840 px, long side at most 2.3 × the short side. To be eligible for Play's promotional formats, use at least 4 at 1080 × 1920 (9:16) or larger. |
| Foldable / tablet screenshots (optional) | Recommended once the foldable layout is polished. Capture from the Pixel Fold emulator (below).                                                                          |

Make the Play phone set at **1080 × 1920**: either an emulator device profile with that
resolution (below) or a 1080 × 2400 capture placed on a 1080 × 1920 canvas with the caption above
it.

## Shot list (8 screens)

Use the same order on both stores. Captions are short and readable at thumbnail size. They name
no prices, no other brands, nothing about tickets or police. The captions and their Spanish live
in `tools/store-screenshots/src/shots.ts`; each scene is set up by the app's screenshot mode
(below).

| #   | Scene      | Screen                                                                  | Caption                                           | Look     |
| --- | ---------- | ----------------------------------------------------------------------- | ------------------------------------------------- | -------- |
| 1   | `map`      | Home map of a downtown with the camera layer and the nearby-count badge | **Know where mapped cameras are**                 | Daylight |
| 2   | `camera`   | Camera detail sheet: type, direction, source OpenStreetMap              | **Camera details from open map data**             | Daylight |
| 3   | `search`   | Place and business search with results near you                         | **Find any place or business**                    | Daylight |
| 4   | `route`    | Route preview, Privacy route on, route comparison and route cards       | **Privacy routes with fewer plate readers**       | Daylight |
| 5   | `navigate` | Turn-by-turn: maneuver banner and trip bar                              | **Clear turn-by-turn guidance**                   | Night    |
| 6   | `drive`    | Drive mode on a simulated drive: camera alert and the speed-limit sign  | **Alerts and speed limits, even without a route** | Night    |
| 7   | `heatmap`  | The camera heat map over a whole city                                   | **See where cameras cluster**                     | Night    |
| 8   | `privacy`  | Settings, "Your data": everything is saved only on this phone           | **No account. No ads. No tracking.**              | Daylight |

Not in the automated set: **multi-stop trips** (add a stop on the route preview by hand if you
want a shot of it), **CarPlay** and the **widgets** (the Simulator's CarPlay window and the Home
Screen can't be driven from a link; take them by hand from the CarPlay simulator window and the
widget gallery if wanted), and iPhone Duo's **outer** display: simctl can't fold the simulator, so
take that set by hand (below). The workflow takes the **inner** display with `devices: duo`.

Rules for every shot:

- **Never show a real home or workplace.** Use public places (a downtown, a park, a library)
  for destinations and searches. The defaults are Civic Center and the Palace of Fine Arts in
  San Francisco, and a search for "library".
- **No operator names.** The camera shot opens a camera that names no operator or brand (many
  San Francisco cameras name the police department as operator, which the store shots must not
  show).
- Show the OpenStreetMap attribution as the app shows it. Don't crop it out.
- Status bar: 9:41, full battery, full signal.
- No device frames: the framing script puts each screenshot on the app's Night drive background
  with rounded corners and no device artwork, at the exact store size, with no alpha channel.

## Automated: the Store screenshots workflow

`.github/workflows/store-screenshots.yml` makes both iPhone sets on GitHub's Xcode 27 runner. Run
it from **Actions → Store screenshots → Run workflow**. It needs the same repository variable
`EXPO_PUBLIC_RELAY_URL` and secret `EXPO_PUBLIC_RELAY_TOKEN` as the EAS build, since search and
routes are live. It takes about an hour, most of it the build.

What it does:

1. Builds the app for the Simulator in **Release** (no developer menu, no LogBox) with
   `EXPO_PUBLIC_SCREENSHOT_MODE=1`.
2. Creates an **iPhone 18 Pro Max** (6.9") and an **iPhone 18 Pro** (6.3") simulator (the newest
   Pro Max / Pro the runner has, if not those), sets the status bar to 9:41 with full battery and
   signal, grants location ("Always") and puts the phone at the `home_point` input.
3. For each scene, launches the app fresh with `sightroute://screenshot/<scene>` as a launch argument and takes the
   screenshot with `xcrun simctl io <device> screenshot`. The Drive shot starts a simulated drive
   along `drive_path` (default: south on Van Ness Avenue toward a plate reader near Market Street) and
   keeps five frames, 45 to 90 seconds in: `06-drive.png` and the spares `drive-a.png` to
   `drive-d.png`. The speed limit sign needs the simulated car on a road with a known limit.
4. Frames each shot with `tools/store-screenshots` at **1320 × 2868** (6.9") and **1206 × 2622**
   (6.3"): caption at the top in Inter ExtraBold and the app's Night drive colors, the screenshot
   scaled below with rounded corners. PNG, RGB, no alpha.

Where the files land (the run's artifacts, kept 30 days):

- `store-screenshots-raw-<lang>-<run>`: `6.9/01-map.png` … `6.9/08-privacy.png`, the same under
  `6.3/`, plus the Drive spares.
- `store-screenshots-framed-<lang>-<run>`: `6.9/<lang>/01-map.png` … and `6.3/<lang>/…`. Upload
  these to App Store Connect in this order.

Inputs: `language` (`en`, or `es` for the Spanish app and captions), `home_point`, `destination`
and `destination_name` (a public place), `search_query`, `drive_path` and `only` (scenes to retake,
such as `search`). Look at every shot
before uploading: if the Privacy route doesn't avoid much, pick another destination; if the
Drive frame misses the alert or the speed limit sign, pick a spare or change `drive_path`.

### Screenshot mode

A build made with `EXPO_PUBLIC_SCREENSHOT_MODE=1` accepts
`sightroute://screenshot/<scene>[?lang=es&to=<lat>,<lon>&name=<name>&q=<query>]`, which does
what a driver would do with a few taps and then shows the real screen with real data: it
finishes onboarding, sets the look and language, and opens the scene's screen (the map with the
nearest plate reader selected, search with the query typed, the route preview to the
destination with Privacy route on, navigation started on the recommended route, Drive, the heat
map zoomed out, or Settings scrolled to "Your data"). The code is in `apps/mobile/src/screenshot/`.

Every other build has it off: store builds never set the flag (a test checks `eas.json`,
`app.config.ts` and `eas-build.yml`), the links then open the map, and the screen is not
reachable.

### Frame screenshots yourself

With raw screenshots in `<raw>/6.9/` and `<raw>/6.3/` named as above (for example from the Mac
steps below):

```bash
npm ci
npm run frame -w tools/store-screenshots -- --in <raw> --out <framed> --lang en
```

The framed files are written to `<framed>/<size>/<lang>/`.

The app changed to the Daylight and Night drive looks on 2026-12-20, so screenshots taken before
then show the old look. Retake them all.

## Capture by hand on the Mac (iOS Simulator)

The workflow above does this for you. To do it by hand (or for the iPhone Duo sets):

You need Xcode 27.1 or later (it includes the iPhone Duo simulator and the iOS 27.1 runtime).
Run these in Terminal from the repo folder.

```bash
# 1. See which simulators you have. Look for iPhone 18 Pro Max, iPhone 18 Pro and iPhone Duo.
xcrun simctl list devices available | grep -E "iPhone (18 Pro|Duo)"

# 2. Build a release-mode app into a simulator (repeat per device name). The relay values are
#    baked in at build time, so export them first or route and search screens won't work.
cd apps/mobile
export EXPO_PUBLIC_RELAY_URL="https://sightroute-relay.YOUR-SUBDOMAIN.workers.dev"   # your relay URL
export EXPO_PUBLIC_RELAY_TOKEN="paste-the-app-token"                 # same as the relay's APP_TOKEN
npx expo run:ios --configuration Release --device "iPhone 18 Pro Max"

# 3. Make the status bar clean.
xcrun simctl status_bar booted override --time "9:41" --batteryState charged --batteryLevel 100 \
  --cellularMode active --cellularBars 4 --wifiBars 3

# 4. Put the simulator somewhere public (example: downtown Atlanta), or simulate a drive
#    between two points at about 15 m/s for the alert and navigation shots.
xcrun simctl location booted set 33.7537,-84.3863
xcrun simctl location booted start --speed=15 33.7490,-84.3880 33.7600,-84.3870 33.7710,-84.3840

# 5. Light or dark mode.
xcrun simctl ui booted appearance light   # or: dark

# 6. Take the screenshot (repeat for each shot in the list).
mkdir -p ~/Desktop/sightroute-shots
xcrun simctl io booted screenshot --type=png ~/Desktop/sightroute-shots/iphone-69-01-map.png

# 7. Check the pixel size matches an accepted size in the table above.
sips -g pixelWidth -g pixelHeight ~/Desktop/sightroute-shots/*.png

# 8. When done, clear the status bar override.
xcrun simctl status_bar booted clear
```

**iPhone Duo:** boot the iPhone Duo simulator (`npx expo run:ios --configuration Release
--device "iPhone Duo"`) and capture once folded and once unfolded. Switch the fold state from the
Simulator's menus (the exact menu item is new in Xcode 27.1; look under **Device** or
**Features**). Each fold state shows a different display, so check with `sips` that the folded
shots are 1398 × 2034 and the unfolded ones 2007 × 2853. If `simctl io` captures the wrong
display, run `xcrun simctl io booted screenshot --help` to see the display options this Xcode
version offers.

`--configuration Release` builds the app with the production JavaScript bundle and no developer
menu. It still needs the dependencies installed (`npm ci` at the repo root) and the CocoaPods
that `expo run:ios` installs for you.

## Capture on an Android emulator

Install [Android Studio](https://developer.android.com/studio/run/emulator), then in **Device
Manager** create:

- a phone with a **1080 × 1920** screen (New hardware profile, 1080 × 1920, about 420 dpi), for
  the Play phone set;
- a **Pixel Fold** (or "7.6" Fold-in with outer display") for the foldable shots. Change the
  posture in the emulator's **Extended controls → Virtual sensors → Device Posture**.

```bash
# Build and install a release build on the running emulator (export the relay values first).
cd apps/mobile
export EXPO_PUBLIC_RELAY_URL="https://sightroute-relay.YOUR-SUBDOMAIN.workers.dev"
export EXPO_PUBLIC_RELAY_TOKEN="paste-the-app-token"
npx expo run:android --variant release

# Clean status bar (Android "demo mode").
adb shell settings put global sysui_demo_allowed 1
adb shell am broadcast -a com.android.systemui.demo -e command enter
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0941
adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false
adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false

# Put the emulator somewhere public. Note: longitude first, then latitude.
adb emu geo fix -84.3863 33.7537
# For a simulated drive, load a GPX/KML route in Extended controls → Location → Routes.

# Screenshot.
adb exec-out screencap -p > ~/Desktop/sightroute-shots/play-01-map.png

# Leave demo mode.
adb shell am broadcast -a com.android.systemui.demo -e command exit
```

## Feature graphic and icon

The brand task renders the icon from `brand/` SVGs. Make the 512 × 512 Play icon and the 1024 ×
500 feature graphic from the same sources: dark background `#0B0F14`, the teal mark `#1F8A70`,
the wordmark, and one line of copy. If Higgsfield or another paid generator is used for
marketing art, quote the cost first and report the credit balance before and after, as the
project's rules require.
