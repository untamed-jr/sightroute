<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-horizontal.svg">
    <img src="brand/logo-horizontal-on-light.svg" alt="Sightroute" width="360">
  </picture>
</p>

<p align="center">
  <strong>Know the cameras on your drive. Keep your trips to yourself.</strong>
</p>

<!--
  App Store and Google Play badges are deliberately absent: the app is not published in either
  store yet. At launch, add Apple's official "Download on the App Store" badge and Google's
  official "Get it on Google Play" badge, linked to the real listings (use the artwork and
  usage rules from Apple's and Google's marketing guidelines, not a shields.io look-alike).
-->

<p align="center">
  <a href="https://github.com/untamed-jr/sightroute/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/untamed-jr/sightroute/ci.yml?branch=main&label=CI&style=flat-square"></a>
  <a href="https://github.com/untamed-jr/sightroute/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/untamed-jr/sightroute?include_prereleases&sort=semver&label=release&style=flat-square"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"></a>
  <img alt="Platforms: iOS and Android" src="https://img.shields.io/badge/platforms-iOS%20%7C%20Android-lightgrey?style=flat-square">
  <a href="https://untamed-jr.github.io/sightroute/data/manifest.json"><img alt="Cameras mapped" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Funtamed-jr.github.io%2Fsightroute%2Fdata%2Fmanifest.json&query=%24.count&label=cameras%20mapped&color=1F8A70&style=flat-square"></a>
  <a href="docs/privacy-data-flows.md"><img alt="No tracking" src="https://img.shields.io/badge/tracking-none-1F8A70?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://www.typescriptlang.org"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white&style=flat-square"></a>
  <a href="https://docs.expo.dev/versions/v58.0.0/"><img alt="Expo SDK 58" src="https://img.shields.io/badge/Expo%20SDK-58-000020?logo=expo&logoColor=white&style=flat-square"></a>
  <a href="https://reactnative.dev"><img alt="React Native 0.88" src="https://img.shields.io/badge/React%20Native-0.88-20232A?logo=react&logoColor=61DAFB&style=flat-square"></a>
  <a href="https://maplibre.org"><img alt="MapLibre" src="https://img.shields.io/badge/MapLibre-396CB2?logo=maplibre&logoColor=white&style=flat-square"></a>
  <a href="https://www.openstreetmap.org/copyright"><img alt="OpenStreetMap data" src="https://img.shields.io/badge/data-OpenStreetMap-7EBC6F?logo=openstreetmap&logoColor=white&style=flat-square"></a>
  <a href="https://prettier.io"><img alt="code style: prettier" src="https://img.shields.io/badge/code_style-prettier-ff69b4?logo=prettier&logoColor=white&style=flat-square"></a>
</p>

**Sightroute** is a free, open-source navigation app for iPhone and Android that shows automated
license plate readers (ALPRs), speed cameras and red-light cameras on a calm, modern map. It gives
you a heads-up as you approach one and, when you ask, plans a **Privacy route** with as few plate
readers as possible. Camera alerts are worked out on your phone, there are no accounts, ads or
analytics, and nothing about your trips is stored on a server.
**Free forever. No ads, no tracking, no accounts.**

> **Status:** pre-release (0.x). US only.
> **Try it on iPhone:** [join the TestFlight beta](https://testflight.apple.com/join/GPkrBgMm). Android testing opens once the Google Play account is verified.
> Background tracking during a trip is implemented but has not been run on a phone yet
> ([details](docs/background-location.md)).

## Why it matters

Automated license plate readers (ALPRs) record the plate, place and time of every car that passes,
not only cars police are looking for. Three reasons people want to know where they are:

- **Privacy.** Scans add up to a searchable record of
  [where drivers go](https://www.eff.org/deeplinks/2026/08/effs-policy-position-alpr-surveillance-eliminate-it-and-reduce-its-harms).
  California's state auditor found agencies keeping images
  [from one year to at least five](https://information.auditor.ca.gov/reports/2019-118/summary.html).
- **Risk of misuse.** A misread plate led to a
  [gunpoint stop in San Francisco](https://wlo.willamette.edu/9thcir/2014/05/green-v.-city--cnty.-of-san-francisco.html),
  and a Kansas police lieutenant
  [pleaded guilty](https://www.yahoo.com/news/former-kechi-pd-supervisor-abused-181802314.html)
  after using the system to track his estranged wife.
- **Limited evidence.** Readers help recover stolen vehicles, but a
  [2021 study](https://nij.ojp.gov/library/publications/do-license-plate-readers-enhance-initial-and-residual-deterrent-effects-police)
  found little clear evidence that they prevent crime in general patrol.

The data often leaves the town that installed the cameras: California's auditor found
[sharing with hundreds of other entities](https://information.auditor.ca.gov/reports/2019-118/summary.html),
and [404 Media reported](https://www.404media.co/ice-taps-into-nationwide-ai-enabled-camera-network-data-shows)
searches in a national network for immigration-related reasons in 2025.

## Features

- **Camera map.** ALPR, speed and red-light cameras from OpenStreetMap on a fast vector map with 3D
  buildings, grouped when zoomed out. It follows the phone's appearance: Daylight (warm light map,
  white cards, dark navy turn banner) in light mode, Night drive (navy map and glass panels) in
  dark mode. Tap a camera for its type, facing direction, operator (when
  OpenStreetMap has one) and source. Map → Layers chooses what the map shows.
- **Alerts, computed on the phone.** A chime, a spoken line ("License plate camera ahead, 500
  feet") and a vibration as you approach. Works with or without a route, and keeps going with the
  screen off or another app in front during a trip. Drive mode (alerts and the speed limit sign
  with no route) starts on its own when you drive off with the map open, and ends once you park;
  Settings → Alerts → "Automatic driving alerts" turns that off. Respects the camera's facing
  direction, so cameras pointing across your road stay quiet. On a route, only cameras within 40 m
  of it alert; off the route, and in Drive mode, every camera ahead can. Alert distance and which
  camera types alert are set in Settings → "Alert me about", separately from what the map shows.
- **Privacy route.** Plans the route with the fewest plate-reader cameras within a sensible detour
  (+35% or +15 min, whichever is larger), and says plainly when some can't be avoided. Speed and
  red-light cameras can be included with one setting.
- **Route preview.** Up to three routes side by side: "Fastest: 24 min, 6 cameras" vs "Privacy
  route: 29 min, 0 cameras".
- **Route options.** Avoid tolls, highways or ferries (Settings → Route options). They apply to
  every route, the Privacy route and reroutes included, and the route card says so.
- **Nearby places.** One tap on the search screen lists gas, food, coffee, EV charging, parking
  or groceries near you, nearest first with the distance, and plans a route to the one you pick.
- **Turn-by-turn navigation.** Voice guidance, maneuver banner, ETA, and automatic rerouting that
  keeps your Privacy route choice. The map zooms out at highway speed, in as a turn comes up, and
  back out after it.
- **Speed limit and your speed.** A speed limit sign for the road you're on, where the limit is
  known, with your speed beside it. Your speed turns red when you're over by the amount you
  choose (0, 5 or 10 mph), with an optional chime.
- **Your vehicle.** Show yourself as the classic dot, an arrow, a car, a sports car, a pickup or a
  motorbike.
- **Share your arrival time.** One tap sends "I'm on my way to …, arriving around 5:40 PM" through
  your phone's share sheet. No link, no live location.
- **Trip summary.** When you arrive or end a trip: time, distance, and how many plate readers you
  passed, compared with the fastest route on a Privacy route. Shown once, never saved.
- **Report a camera to OpenStreetMap.** Touch and hold the map (or tap the pin button) to report a
  missing plate-reader, speed or red-light camera, or tap "This camera is gone or wrong" on a
  camera. After a one-time explainer, the app posts a public, anonymous OpenStreetMap note for
  volunteers to review. Sightroute keeps no copy, and sending is limited to 5 reports an hour.
- **Where I parked.** At the end of a trip the app offers "Save parking spot here?", and "I parked
  here" is on the map's pin button. One spot, kept on the phone only with an optional note
  ("Level 3, row B"), shown as a "P" on the map. Tap it to route back to your car or clear it. It
  clears itself after 7 days.
- **Foldables first.** Adaptive layouts for iPhone Duo and Android foldables: map plus side panel
  when open, map above guidance when half-folded, nothing interactive on the hinge.
- **Works offline where it matters.** The map's camera layer and alerts keep working without a
  connection; routing, search and map tiles for new areas need the network.
- **Accessible.** Dynamic Type, VoiceOver and TalkBack labels, large touch targets, high contrast,
  Reduce Motion.

**Coming in a later update:**

- Apple CarPlay (map, search, route preview and guidance on the car's display). The code is in the
  repository behind a build flag; see [docs/carplay.md](docs/carplay.md).
- Your trip on the iPhone Lock Screen and in the Dynamic Island (a Live Activity): the next turn,
  arrival time and camera warnings without unlocking the phone. Updated on the phone only, with
  no push server. Also behind a build flag; see [docs/live-activity.md](docs/live-activity.md).
- Siri and Shortcuts ("Privacy route home with Sightroute") and Home Screen and Lock Screen
  widgets that count the cameras near you. Nothing new leaves the phone. Behind build flags; see
  [docs/shortcuts-and-widgets.md](docs/shortcuts-and-widgets.md).

## Privacy, plainly

- **No account, no ads, no analytics, no crash-reporting SDKs, nothing sold.**
- **Your live location stays on your phone for alerts.** Camera alerts, off-route checks and
  navigation progress are computed on the device. During a trip, also with the screen off, your
  position is sent for two things: a new route when you leave the planned one, and the speed limit
  sign when there is no route to read the limit from (Drive mode, or off route), which sends your
  last few positions through the relay to look up the road's limit, at most every 20 seconds while
  moving. Turn the sign off in Settings to stop it. Location leaves the phone only for a feature
  that needs it, and we never store it, sell it or use it for anything else.
- **What leaves the phone:** only the points of a route you request (start, destination and any
  stops; a Privacy route also sends the positions of cameras to steer around), the text you
  search for (with a location hint rounded to about 1 km), and, when you tap a nearby-places
  category (or a search finds no business and the app looks the text up as a business name),
  that category or text and your location rounded to about 1 km. They go through our relay, a
  Cloudflare Worker that logs nothing, keeps nothing about you and strips your IP address and
  headers before passing the request to the routing and search service
  ([Geoapify](https://www.geoapify.com/)). To save Geoapify credits, search text and the rounded
  area may sit in the relay's Cloudflare edge cache for up to an hour, so identical searches are
  answered without asking Geoapify again; it is not tied to who searched and expires on its own.
- **Map tiles** come straight from [OpenFreeMap](https://openfreemap.org), which sees your IP
  address and the map area you load, like any map website.
- **The camera dataset** is one nationwide file from GitHub Pages, checked for a newer version when
  the app starts, so downloading it reveals nothing about where you are.
- **Everything you save** (settings, favorites, recent searches) stays on the phone. Settings can
  clear it.
- **Location permission is "While Using" only.** Never "Always". During a trip (one you start, or
  Drive mode starting on its own while you drive with the app open), the app keeps location
  running in the background (iOS shows its location indicator, Android shows a notification) and
  stops when you end it or, for an automatic Drive, once you park. There is no microphone permission. On Android 13 and later it asks
  once to show that notification.

The full list of data flows is in [docs/privacy-data-flows.md](docs/privacy-data-flows.md), and
the privacy policy is on the [website](https://untamed-jr.github.io/sightroute/privacy.html).

## How it works

```mermaid
flowchart LR
  subgraph Phone["Your phone"]
    App["Sightroute app<br/>alerts and matching on-device"]
  end
  App -- "route endpoints, search text" --> Relay["Privacy relay<br/>Cloudflare Worker, no logs"]
  Relay -- "IP and headers stripped" --> Geoapify["Geoapify<br/>routing and search"]
  App -- "map tiles" --> OFM["OpenFreeMap"]
  Action["Nightly GitHub Action"] -- "Overpass query" --> OSM[("OpenStreetMap<br/>Overpass API")]
  Action -- "cameras.v1.json" --> Pages["GitHub Pages dataset"]
  Pages -- "one nationwide file" --> App
```

1. Every night a GitHub Action queries OpenStreetMap for US cameras (trying three public Overpass
   servers in turn), validates them, and publishes a compact dataset to GitHub Pages. If every
   server fails, it republishes the snapshot bundled with the app instead.
2. The app ships with a snapshot of that dataset and, each time it starts, checks for a newer one
   and downloads it only if there is one.
3. While you drive, the app matches your position against the cameras on the phone and alerts you.
4. For a Privacy route, the app asks the relay for routes, counts the plate readers within 25 m of
   each (alerts on a route use 40 m), then asks again with those cameras excluded (at the point on the route beside each camera), up to six rounds, and recommends the
   route with the fewest cameras within the detour limit.

More detail: [docs/architecture.md](docs/architecture.md).

## Foldables

Sightroute treats foldables as first-class devices, not stretched phones:

- **iPhone Duo:** layouts adapt to every fold state, and nothing interactive sits under the hinge.
  iOS builds use Xcode 27.1 (the iOS 27.1 SDK) so the app can use iPhone Duo's hinge and posture
  APIs where available.
- **Android foldables:** Jetpack WindowManager reports posture and the hinge. In tabletop posture
  the map sits above the fold with guidance and controls below.
- **Layout by window size:** compact (overlay sheet), medium (single pane) and expanded (map plus
  a side panel), with breakpoints at 600 and 840 dp.

## Repository layout

```
apps/mobile/        Expo (React Native, TypeScript) app, including modules/fold-posture, modules/carplay and modules/live-activity
packages/core/      Pure TypeScript: geo math, camera matching, alerts, Privacy route planner
workers/relay/      Cloudflare Worker privacy relay for routing and search
tools/camera-data/  OpenStreetMap → camera dataset builder (runs nightly)
tools/map-style/    Builds the bundled Daylight and Night drive map styles from OpenFreeMap Liberty
site/               Website and privacy policy (GitHub Pages), plus the published dataset
store/              App Store and Google Play listings, review notes, privacy answers
brand/              Logo and icon sources
docs/               Architecture, release process, owner setup, privacy data flows, CarPlay, Live Activity
```

## Development quickstart

You need **Node 22** (`.nvmrc`) and npm 10+.

```bash
git clone https://github.com/untamed-jr/sightroute.git
cd sightroute
npm ci
npm run check        # format check, lint, typecheck and all tests
```

Run the app:

```bash
cd apps/mobile
npx expo run:ios       # or: npx expo run:android  (builds and installs a development build)
npx expo start         # afterwards, to start the JavaScript dev server
```

Sightroute uses native modules (MapLibre, background location, the foldable posture module), so
it needs a [development build](https://docs.expo.dev/develop/development-builds/introduction/)
and won't run in Expo Go. iOS development needs a Mac with Xcode 27.1 or later; Android needs
Android Studio. Routing and search need a relay URL and token in `EXPO_PUBLIC_RELAY_URL` and
`EXPO_PUBLIC_RELAY_TOKEN`; the map, cameras and alerts work without them. See
[CONTRIBUTING.md](CONTRIBUTING.md) for details.

## Data and attribution

- **Camera locations** come from [OpenStreetMap](https://www.openstreetmap.org/copyright),
  © OpenStreetMap contributors, available under the
  [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The
  Sightroute camera dataset is a derived database and is published under the ODbL too, at
  `https://untamed-jr.github.io/sightroute/data/cameras.v1.json` with a `manifest.json`. See
  [NOTICE](NOTICE).
- **What's mapped:** automated license plate readers, such as those sold by Flock Safety, tagged
  `man_made=surveillance` + `surveillance:type=ALPR`; speed cameras (`highway=speed_camera` and
  `enforcement=maxspeed`); and red-light cameras (`enforcement=traffic_signals`). Only fixed
  infrastructure that volunteers have mapped is shown, so coverage varies by area. The snapshot
  bundled with the app (built 2026-12-18) holds 150,793 mapped cameras (148,933 plate readers,
  1,420 speed cameras and 440 red-light cameras), and the count changes as the map does.
- **Missing or wrong camera?** Fix it on [OpenStreetMap](https://www.openstreetmap.org/edit) and
  the nightly build picks it up, or use the
  [camera issue form](https://github.com/untamed-jr/sightroute/issues/new?template=camera_data.yml).
- **Map tiles** by [OpenFreeMap](https://openfreemap.org). **Routing and search**
  [powered by Geoapify](https://www.geoapify.com/), using OpenStreetMap data, through our relay.
  The relay can also use a self-hosted Valhalla and Pelias instead
  ([workers/relay](workers/relay/README.md)).
- The repository's name is historical. Sightroute is not affiliated with Flock Safety or with any
  other camera-mapping project.

## Support the project

Sightroute is free, with no ads, no in-app purchases and no data sales, and it will stay that way.
If you'd like to help cover developer-account and routing costs, a donation link will appear here
and on the [website](https://untamed-jr.github.io/sightroute/) soon. Giving is entirely optional and
unlocks nothing.

<!-- TODO(owner): add the donation link once the platform is chosen. -->

You can also help by mapping cameras on OpenStreetMap, testing on a foldable, or contributing
code.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the commit style
([Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/)) and the PR checklist,
and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security or privacy issues privately
as described in [SECURITY.md](SECURITY.md).

## License

Code: [Apache License 2.0](LICENSE). Copyright untamed-jr.
Anyone may use, change and share it, but redistributions must keep the [NOTICE](NOTICE) file,
which credits untamed-jr as the original creator (Apache-2.0 section 4(d)). The Sightroute name
and logo are not licensed for use (section 6).

Camera data: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), © OpenStreetMap
contributors.
