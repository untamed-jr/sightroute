# Architecture

A summary of how Sightroute is built. The full reasoning is in the
[design spec](superpowers/specs/2026-12-18-camera-aware-navigation-app-design.md) and the
[v0.1 plan](superpowers/plans/2026-12-18-sightroute-v0.1.md). The plan is a record of how the work
was split up. Where this page or the plan disagrees with the code, the code is right, and the
doc should be fixed.

## Principles that shape the design

1. **Compute on the phone.** Camera matching, alerts, off-route detection and route scoring run
   on the device, so none of them sends the user's live location anywhere.
2. **Send as little as possible.** Only route endpoints (with any Route options; a new route after
   leaving the planned one starts at the current position), search text, a search bias or
   category-search point rounded to 0.01°, and, with the speed limit sign on and no route to read
   the limit from, a short trace of recent positions go out, through a relay that keeps
   nothing about who asked (identical searches may be answered from its one-hour shared cache).
3. **Keep working when the network doesn't.** The map's camera layer and alerts run from a
   bundled or cached dataset; only routing and search need the relay.
4. **Don't lock in a provider.** The app speaks only the Valhalla and Pelias API shapes. The relay
   translates them for Geoapify, the live provider, and can instead pass them through to a
   self-hosted Valhalla and Pelias (`PROVIDER` in `workers/relay/wrangler.toml`).
5. **Thin UI over tested logic.** Everything that can be pure TypeScript lives in `packages/core`
   with unit tests. The app is a UI over it.

## Monorepo layout

npm workspaces, Node 22, TypeScript strict everywhere.

```
apps/mobile/                Expo SDK 58 app (React Native, expo-router)
  src/app/                  Screens: index (map), search, route, navigate (trips and Drive mode), settings, about, onboarding
  src/map/                  MapLibre map, camera layer and detail sheet, layers sheet, route layer, user location
  src/data/                 Camera dataset loading and the in-memory index
  src/api/relay.ts          Relay client (RouteProvider + search + category places)
  src/routing/              usePlannedRoutes: route preview state; place search; useCategoryPlaces: search chips
  src/nav/                  Location task, navigation session, voice, banners; tripHub (the trip shared with CarPlay);
                            follow zoom, speed limit sign, share ETA, trip summary
  src/carplay/              CarPlay: controller, map surface, template payloads (docs/carplay.md)
  src/liveActivity/         Live Activity: content, update throttling, session (docs/live-activity.md)
  src/alerts/               Camera alert hook, alert card, sounds, route-alert filter
  src/layout/               Window-size and fold-posture layout (AdaptiveShell)
  src/state/                Persisted zustand stores: settings, places
  src/theme/, src/i18n/     Design tokens; every UI string (en.ts plus map.ts, nav.ts, routing.ts)
  modules/fold-posture/     Local Expo module: hinge and posture (Android WindowManager, iOS 27.1 SDK)
  modules/carplay/          Local Expo module: CarPlay templates and scene (iOS)
  plugins/withCarPlay.cjs   Config plugin: CarPlay entitlement and scene, only with SIGHTROUTE_CARPLAY=1
  modules/trip-audio/       Local Expo module: voice and chime audio session (iOS), "is a call active" (both)
  modules/live-activity/    Local Expo module: the trip's Live Activity, and its widget extension (iOS)
  modules/shortcuts/        Local Expo module: Siri and Shortcuts actions (iOS)
  modules/widgets/          Local Expo module: the widget snapshot, and the widget extension (iOS)
  plugins/withLiveActivity.cjs  Config plugin: the widget extension, only with SIGHTROUTE_LIVE_ACTIVITY=1
  index.ts                  Entry: expo-router, plus CarPlay registration for launches from the car
packages/core/              Pure TS: geo, polyline, spatial index, direction, matching, planner,
                            progress, alerts, Valhalla/Pelias adapters, dataset codec, formatting
workers/relay/              Cloudflare Worker: /v1/route, /v1/autocomplete, /v1/search, /v1/places, /v1/reverse (not used by the app yet), /v1/health; Geoapify by default
tools/camera-data/          CLI: Overpass → normalize → validate → cameras.v1.json + manifest.json
                            (site/data/, and with --app-snapshot the copy bundled in the app)
tools/map-style/            Script: pinned OpenFreeMap Liberty → the bundled Daylight and Night drive
                            map styles (apps/mobile/assets/map/)
site/                       Static GitHub Pages site: landing, privacy, terms, support, data/
store/                      Store listings, review notes, privacy answers, screenshot specs
brand/                      Logo and icon sources (SVG)
docs/                       This page, owner setup, release process, privacy data flows, spec and plan
.github/workflows/          ci, pages, camera-data, relay-deploy, relay-smoke, release-please, eas-build
```

## Module responsibilities

| Module              | Owns                                                                                                                                                                                                                                                                                                                                                                                   | Does not do                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `packages/core`     | Types (`Camera`, `Route`, `Place`…), haversine and bearing math, polyline codec, `CameraIndex` grid index, `isRelevantToTravel`, `camerasOnRoute`, `planRoutes`, `snapToRoute`, `createOffRouteDetector`, `createAlertEngine`, Valhalla/Pelias request and response adapters, `roundForPrivacy`, compact dataset codec, distance and duration formatting, speed limit lookup and units | Any I/O, React, or platform API                       |
| `apps/mobile`       | UI, permissions, location updates, audio and speech, haptics, file cache, persistence, layout                                                                                                                                                                                                                                                                                          | Business logic that could be pure (that goes in core) |
| `workers/relay`     | Auth by app token (every endpoint except `/v1/health`), input limits, rounding bias coordinates, adding the US filter, adding the upstream API key, translating Valhalla/Pelias to and from Geoapify, rate limiting (Workers Rate Limiting binding, keyed by a hash of the IP), `cache-control: no-store`                                                                              | Logging, storage, forwarding client headers or IPs    |
| `tools/camera-data` | Querying Overpass, normalizing OSM tags to `Camera`, skipping malformed elements, deduping, writing the dataset and manifest with counts and SHA-256                                                                                                                                                                                                                                   | Serving data (GitHub Pages does)                      |
| `site/`             | Public pages and hosting the dataset                                                                                                                                                                                                                                                                                                                                                   | Tracking of any kind: no analytics, no external fonts |

## Map styles and the two looks

The app has two looks, picked by the phone's light or dark appearance through `useTheme`:
**Daylight** in light mode and **Night drive** in dark mode. Each has a map style and a set of
theme colors (`src/theme/tokens.ts`); the app's own text is Inter, loaded before the splash screen
hides (`src/theme/fonts.ts`).

- **Map styles are bundled.** `apps/mobile/assets/map/daylight.json` and `night.json` are generated
  by `npm run map-style` (`tools/map-style/build.mjs`), which recolors a pinned copy of
  OpenFreeMap's Liberty style. `MAP_STYLES` in `src/map/styles.ts` hands them to MapLibre as
  style objects, so no style is fetched at run time. Tiles, glyphs and sprites still come from
  OpenFreeMap only. CarPlay uses the same two styles.
- **Don't edit the generated JSON.** Change the palettes or rules in `build.mjs` and rerun it.
  `tests/mapStyles.test.tsx` validates both styles against MapLibre's style spec and checks the tile
  host; `tools/map-style/README.md` covers updating the pinned Liberty copy.
- **The app's own layers** (route line, camera pins, the Night drive pin glow, the puck) read the
  theme colors, so they switch with the map style. Pin glyphs are PNGs: white in Daylight and a
  dark-ink twin in Night drive, made by `node scripts/render-icons.mjs --glyphs`.
- **Store screenshots** show the looks, so retake them whenever the looks change.

## Data flows

`docs/privacy-data-flows.md` is the authoritative description. In short: only route endpoints,
search text and, for category search, a point rounded to about 1 km leave the phone, through the
no-log relay. Map tiles come from OpenFreeMap, which sees
the device's IP address. The camera dataset comes from GitHub Pages. Everything else stays on the
device. The app declares only the location (and, on Android, notification) permissions it needs;
see the permissions table there.

```mermaid
flowchart LR
  subgraph Phone
    App["Sightroute app"]
    Core["packages/core<br/>alerts, matching, planner"]
    Store[("On-device storage<br/>settings, favorites, recents,<br/>cached dataset")]
    App <--> Core
    App <--> Store
  end
  App -- "route endpoints, search text<br/>(bias rounded to 0.01°)" --> Relay["Cloudflare Worker relay<br/>no logs, headers stripped"]
  Relay -- "API key added,<br/>translated" --> Geoapify["Geoapify<br/>routing and search"]
  App -- "tile requests" --> OFM["OpenFreeMap tiles"]
  GHA["Nightly GitHub Action"] -- Overpass query --> OSM[("OpenStreetMap<br/>Overpass API")]
  GHA -- "cameras.v1.json + manifest" --> Pages["GitHub Pages"]
  Pages -- "one nationwide file" --> App
```

### Camera dataset lifecycle

1. `camera-data.yml` runs nightly at 07:17 UTC and calls `pages.yml`, whose build job queries
   Overpass (once per night) for ALPRs
   (`man_made=surveillance` + `surveillance:type=ALPR`), speed cameras (`highway=speed_camera`,
   `enforcement=maxspeed` relations) and red-light cameras (`enforcement=traffic_signals`) in
   the US. The tool rotates through three public Overpass servers (overpass-api.de,
   maps.mail.ru and overpass.private.coffee), one per attempt, six attempts in all with
   exponential backoff.
2. The tool normalizes tags (direction from `direction` or `camera:direction`, including
   `;`-lists and cardinal letters), skips bad elements and duplicates, and writes
   `cameras.v1.json` plus `manifest.json` (count, counts by type, SHA-256, bytes, ODbL licence
   and attribution). The compact format is
   `{ v: 1, t: <ISO time>, o?: string[], c: [[id, lat×10⁶, lon×10⁶, typeCode, dirs?, opIndex?], ...] }`:
   coordinates are integers × 10⁶ and type codes are 0 (ALPR), 1 (speed), 2 (red light). `o` is a
   table of distinct operator names (the OSM `operator` tag, else `brand`), so each name is stored
   once; the optional sixth element of a row indexes into it. `dirs` is `0` when a camera has an
   operator but no known directions, and the sixth element is left out when there is no operator.
   Decoding is tolerant: a file without `o`, or a row with an out-of-range or non-integer index,
   still decodes, just without an operator. The app shows the operator on a camera's detail sheet
   when there is one.
3. The same `pages.yml` run publishes `site/` and the data to GitHub Pages at
   `https://sightroute.app/data/cameras.v1.json` and `manifest.json`. It refuses to
   publish a freshly built dataset with fewer than 50,000 cameras. If every Overpass attempt
   fails (or the result is below that floor), the workflow republishes the snapshot bundled with
   the app instead, after checking that its bytes match its manifest, so the site and the data
   stay online but are not refreshed that night. The first build (2026-12-18) found 150,790
   cameras.
4. The app ships with a bundled snapshot (`apps/mobile/assets/data/cameras.v1.camdata`, written
   by `--app-snapshot`; 150,793 cameras at its last build). At launch it loads the cached copy or
   the bundled one, then fetches the manifest once per app start (and when you tap Refresh in
   Settings). It downloads the data file only when the manifest's SHA-256 differs and its build
   is newer than the data on the phone, and checks the download against the manifest before using
   it. There is no background fetch.

## The camera-avoidance loop (Privacy route)

`planRoutes` in `packages/core`, called by `usePlannedRoutes` in the app:

```mermaid
flowchart TD
  A["Request route with 2 alternates"] --> B["Score each route:<br/>cameras within 25 m of the line<br/>facing the travel direction"]
  B --> C{"Privacy route on<br/>and best route has<br/>ALPR hits?"}
  C -- no --> R["Recommend fastest"]
  C -- yes --> D["Add all hit cameras to<br/>exclude_locations, cumulative"]
  D --> E["Re-request and score"]
  E --> F{"Fewer than 6 rounds<br/>and still hits?"}
  F -- yes --> D
  F -- no --> G["Pool every route seen.<br/>Drop any slower than<br/>max(fastest × 1.35, fastest + 15 min)"]
  G --> H["Recommend fewest avoid-type cameras,<br/>tie-break by duration"]
  H --> I["Report avoidedCount and unavoidableCount"]
```

- A camera counts as a hit when it is within the buffer (25 m) and `isRelevantToTravel` says it
  faces along the road in either direction (within 60°). Cameras with no direction data always
  count.
- By default the loop avoids ALPRs only. The setting "Also avoid speed & red-light cameras" adds
  them. Speed and red-light cameras always alert.
- The planner asks for 2 alternates, but Geoapify returns one route per request, so with the live
  relay each response has a single route. A normal route preview therefore shows one route; a
  Privacy route compares the fastest route with the ones found while avoiding cameras. A
  self-hosted Valhalla (`PROVIDER = "valhalla"`) still returns alternates.
- It stops after 6 rounds. In dense areas it returns the best route found with
  `unavoidableCount > 0` instead of failing, and the route card says "N cameras can't be avoided
  on this trip".
- If an avoidance round fails, the planner waits about 1 s and retries it once, since mobile
  connections drop for a moment. It does not retry an HTTP 429 (the relay asks the app to wait a
  minute) or a router answer such as no route around the cameras. If the round still fails, the
  loop stops and the plan returns the best route found so far with `degraded` set and a
  `degradedReason`: `rate_limited` (HTTP 429), `network` (no answer: no connection or a timeout)
  or `error` (anything else). The route card then says "Couldn't finish finding a Privacy route"
  with the reason ("Sightroute is busy right now", "The connection dropped") and makes no
  "can't be avoided" claim, and the preview offers Try again. If the first request fails, it
  shows "Routing temporarily unavailable" while the map and alerts keep working.
- On reroute (off the route for 2 consecutive fixes beyond 40 m plus GPS accuracy, and at least
  10 s since the last reroute), the same loop runs again with the same Privacy route setting.
- **Alleys and parking aisles** (`packages/core/src/serviceRoads.ts`). Geoapify has no option to
  penalise service roads, so the planner checks for them: every request carries
  `road_classes: true`, and the relay returns the stretches whose class is `service_other` as
  `Route.serviceRoads`. Up to 150 m at the start or end of a leg is fine, and under 60 m in
  between. If the fastest route has more, it is asked for again with avoid points in the middle of
  the blocks past the first 60 m; if that doesn't help, once more with points only past 200 m. The
  answer replaces the route if it is clearly less on service roads, at most 2 minutes longer (less
  for a small gain) and adds no U-turn; otherwise the route stays, as it does when the service
  road is the only access. Privacy rounds keep the points that worked, after the camera points,
  and give them up if they stand in the way; a Privacy pick is never swapped for one with more
  cameras. The step stops after 6 s and never fails or degrades a plan. Routes from the backup
  router have no road classes and are left alone. Reroutes and CarPlay use the same planner.
- **Route options** (Settings → Route options: avoid tolls, highways, ferries; all off by default)
  go on every request of the plan as `RouteRequest.avoid`: the first request, each avoidance
  round and reroutes, which keep the options the trip started with. Core sends them as Valhalla's
  `costing_options.auto.use_tolls` / `use_highways` / `use_ferry` = 0, and the relay turns them
  into Geoapify's `avoid=tolls|highways|ferries` ahead of the camera points. Each one adds 1
  Geoapify credit to every request. The route cards say "Avoiding tolls and ferries" and so on.
- **Stops** (Route preview → Add stop; up to 3, `MAX_TRIP_STOPS`): the search screen opens in
  "add a stop" mode (`/search?stop=1`), so a search or category result (gas, food, ...) is added
  to `useTrip`'s `stops` instead of replacing the destination. Stops can be removed and moved
  earlier or later; each change re-plans, the fastest route only: the Privacy rounds (several
  requests per plan, each paying for every stop) run once the driver asks, with Compare, the
  Privacy route switch or Go. The trip is planned as one multi-leg route:
  `RouteRequest.stops` become Valhalla `break` locations (Geoapify `stopover` waypoints), every
  avoidance round carries them, and cameras are counted and excluded along all the legs. Core
  keeps the leg boundaries in `Route.legs`. Stops live in memory with the trip and are never
  stored. Each stop adds Geoapify credits to every request (see `workers/relay/README.md`).
- **Through the stops** the navigation session tracks the leg being driven. Within 30 m of the
  next stop on that leg's last 200 m it says "You have reached your stop." (a stop driven past
  with no fix that close, on the route and over 30 m beyond it, counts as reached without a
  word, so a GPS gap can't keep the trip from ending), drops the stop from
  the trip (`reachStop`), shows "Arrived at <stop> · on to <next>" for 15 s and carries on; the
  trip only ends (arrival sheet, summary) at the destination once every stop is behind. Voice
  says "Your stop is … ahead" for an arrival before the last, and the banner titles it "Stop:
  <name>". Reroutes go through the stops still ahead, and a reroute still planning through a stop
  just reached is dropped. Stops are numbered on the preview map, the trip map and CarPlay.

## Category search

The search screen's chips (Gas, Food, Coffee, EV charging, Parking, Groceries) call
`/v1/places` with the category and the phone's last known position rounded to 0.01°, the same
rounding as the search bias. The relay asks Geoapify's Places API for up to 20 places in a 10 km
circle (1 credit) and returns US results only. `useCategoryPlaces` measures each distance from
the precise position on the phone (`placesByDistance` in core), lists them nearest first, and asks
once per category per visit. A place opens the route preview like any search result.

## The alert engine

`createAlertEngine` runs on every location fix during a drive or navigation session:

- Ignores fixes with accuracy worse than 100 m.
- Looks only at cameras ahead: the bearing to the camera must be within 60° of the heading (from
  the fix, or from the last two fixes).
- Applies the same facing-direction check as the planner.
- Alerts at the configured distance (500 m default; at least 800 m when moving at 20 m/s or
  faster), repeats once at 150 m, and re-arms a camera once the driver is 100 m past it. Each
  camera alerts once per pass.
- The app turns each alert event into a chime, a spoken line ("License plate camera ahead, 500
  feet") and haptics, according to Settings.

Which cameras may start an alert depends on the trip:

- **Route mode:** only cameras within 40 m of the route line (`ROUTE_ALERT_BUFFER_METERS` in
  `apps/mobile/src/alerts/nearest.ts`), which keeps out cameras on parallel streets and overpasses.
  The engine still checks which way each one faces. This is separate from the 25 m used to count
  cameras on a route when planning.
- **Off route, and in Drive mode:** every camera ahead can alert, because there is no route line
  to say which road you are on.

Two settings are deliberately separate: **Map → Layers** sets only what the map shows and the
nearby list counts (`mapCameraTypes`), and **Settings → "Alert me about"** sets what alerts
(`alertTypes`). Hiding a type on the map does not turn off its alerts.

## Driving extras

All worked out on the phone; nothing new is stored except four settings in the persisted settings
store (`puckStyle`, `showSpeedLimit`, `speedingThreshold`, `speedingChime`).

- **Follow camera** (`apps/mobile/src/nav/followCamera.ts`, pure and tested): the trip map's zoom
  goes smoothly from 17 at town speed (9 m/s) to 15 at highway speed (29 m/s), eases in toward
  17.75 within 300 m of a turn and back out after it, and never changes faster than 0.6 zoom
  levels a second. With Reduce Motion it moves in whole steps only, with no turn zoom, and holds
  a step until the speed is clearly past the boundary. The
  phone's `NavMap` and `CarPlayMap` both use it (CarPlay half a level wider, plus its zoom
  buttons). Tilt and recenter are unchanged.
- **Vehicle marker** (`src/map/PuckLayer.tsx`): the original dot, or an arrow, car, sports car,
  pickup or motorbike, chosen in Settings → Driving. Original SVGs in `brand/puck/`, rendered to
  `apps/mobile/assets/puck/` at @1x/@2x/@3x by `node scripts/render-icons.mjs --pucks`. Drawn as a
  MapLibre symbol turned to the course and flat on the tilted map, on the phone's trip map and
  CarPlay; the dot while the course is unknown. The home map uses MapLibre's native user location, which the app does not draw.
- **Speed limits.** With the sign on, route requests carry `speed_limits: true`
  (`RouteRequest.speedLimits`). The relay then adds Geoapify's `route_details` (one more credit
  per request, shared with the road classes above) and returns per-leg `speed_limits` spans by shape index, which core parses into
  `Route.speedLimits`, dropping anything malformed. `speedReadout` (`src/nav/speedReadout.ts`)
  shows the span for the segment the driver is snapped to, only while on the route, and the speed
  only from a valid GPS speed; unknown means no sign, never a guess. Red, and "over the limit" in
  the VoiceOver label, once the displayed speed is over the displayed limit by the threshold
  (0/5/10 mph or 0/8/16 km/h). The optional chime is played by the trip's host
  (`useTripSession`), once per time over, so it never plays twice with CarPlay connected. CarPlay
  shows no sign: its window may only draw a map.
- **Share arrival time** (`src/nav/shareEta.ts`): the system share sheet with one line of text
  ("I'm on my way to …, arriving around 5:40 PM (Sightroute)"). No link and nothing live; the
  app sends nothing itself.
- **Trip summary** (`src/nav/tripSummary.ts`): `useTripSession` reads the plan when the trip
  starts (arrival clears it) and feeds each snapshot to a tracker. A camera counts as passed when
  it is on the route being driven by the planner's own test (`camerasOnRoute`: within 25 m and
  facing the road, any type, whatever the alert settings), so the count matches the route
  preview's, and the driver's position along that route is past it. Off the route nothing counts,
  and after a reroute cameras behind the join point don't. On arrival or End the phone shows the
  card once; Done returns to the map. Not stored. A trip hosted by CarPlay shows no summary.

## Background location

Built; the full write-up, with what was read in the Expo sources and what is not yet verified on
a device, is [background-location.md](background-location.md). In short:

- Permission is "When In Use" only, on both platforms. The app never requests "Always" or
  Android's `ACCESS_BACKGROUND_LOCATION`, which is blocked in `app.config.ts`.
- A trip (turn-by-turn or Drive mode) starts a TaskManager location task
  (`apps/mobile/src/nav/locationTask.ts`). iOS: `UIBackgroundModes` is exactly `location` and
  `audio`; updates continue while the app is in the background, with the system's location
  indicator shown, and stop when the trip ends. Android: a location foreground service with a
  persistent notification ("Sightroute is guiding your trip" or "Camera alerts are on").
- If the task can't start, the app falls back to foreground-only updates.
- Drive mode also starts on its own (Settings → Alerts → "Automatic driving alerts", on by
  default): the map home watches its own foreground positions and opens `/navigate?mode=drive&auto=1`
  after about 6 s above 15 mph, never during a trip. That Drive ends on its own after 2.5 min under
  3 mph. Ended by hand, nothing starts again until the phone has been stopped for 2.5 min. The
  logic is the pure `apps/mobile/src/nav/autoDrive.ts`, fed by `nav/useAutoDrive.ts`.
- The `audio` mode is there so the alert chime and spoken guidance still play with the screen
  off. The app records nothing: no microphone, no media-playback service.

## Foldables

- `useLayoutMode()` turns window size and fold posture into a layout: **compact** below 600 dp,
  **medium** from 600 dp (single pane), **expanded** from 840 dp (map plus a 360 dp side panel),
  and **tabletop** when half-open with a horizontal hinge (map above, guidance and controls
  below).
- `<AdaptiveShell map panel />` renders that layout and never places content inside the hinge
  rectangle.
- `modules/fold-posture` reports posture and the hinge rectangle. On Android it uses Jetpack
  WindowManager's `FoldingFeature`. On iOS it uses the iOS 27.1 SDK's hinge API, compiled only
  when the compiler supports it and guarded by an availability check; otherwise it reports
  `unknown` and the layout falls back to window size alone. No device names are hardcoded.
- iPhone builds use Xcode 27.1 (see [release.md](release.md)) so the iOS 27.1 APIs are available.
  Adaptive layouts and hinge avoidance are required for 0.1; posture effects and iPhone Duo's
  vertical navigation controls are best-effort.

## CarPlay

Off by default; built with `SIGHTROUTE_CARPLAY=1`. The CarPlay scene starts a second React Native
surface (a map only) on the phone UI's JavaScript runtime, and `src/carplay/controller.ts` turns
CarPlay's templates into calls on the same search, planner, stores and trip session the phone
uses. A trip is run by one host (the phone's trip screen, or the CarPlay surface for a trip
started in the car) and shared through `src/nav/tripHub.ts`. Details, the owner's steps and the
test checklist are in [carplay.md](carplay.md).

## Live Activity

Off by default; built with `SIGHTROUTE_LIVE_ACTIVITY=1`, which adds a widget extension target to
the iOS project. `useTripSession` feeds the trip to `src/liveActivity`, which decides what the
Lock Screen and Dynamic Island show and sends only meaningful changes to ActivityKit through
`modules/live-activity`. Updates are local: there is no push token and no server. Details, the
owner's steps and the test checklist are in [live-activity.md](live-activity.md).

## Siri, Shortcuts and widgets

Off by default; built with `SIGHTROUTE_SHORTCUTS=1` and `SIGHTROUTE_WIDGETS=1`. Both come into
the app as links (`sightroute://shortcut/…`, `sightroute://drive`), which are expo-router routes
that work in every build; `src/shortcuts` decides what each does. An App Intent leaves its link
for JavaScript through `modules/shortcuts`. The widget extension draws a snapshot (a camera count,
a time, whether Home is set; no coordinates) that `src/widgets` writes to an App Group through
`modules/widgets`. A build has at most one widget extension, which also draws the Live Activity
when both are on. Details and the owner's steps are in
[shortcuts-and-widgets.md](shortcuts-and-widgets.md).

## CI and automation

| Workflow             | Trigger                                                                                | Does                                                                                                                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml` (CI)        | push to `main`, pull requests, manual                                                  | `npm run check`; a JS bundle export for iOS and Android; on `main` and manual runs only, an Android debug build and an iOS simulator build (Xcode 27.1, with CarPlay, the Live Activity, Shortcuts and the widgets on) |
| `camera-data.yml`    | nightly at 07:17 UTC, manual                                                           | Calls `pages.yml` so the dataset is rebuilt and published                                                                                                                                                              |
| `pages.yml` (Pages)  | push to `main` touching `site/`, `tools/camera-data/`, `dataset.ts`, manual, or called | Builds the dataset from OpenStreetMap (falling back to the bundled snapshot), then deploys the site and data to GitHub Pages                                                                                           |
| `relay-smoke.yml`    | manual                                                                                 | Calls the deployed relay like the app does (routes, no-route, autocomplete, reverse, places) and checks the answers parse; prints summaries only                                                                       |
| `relay-deploy.yml`   | manual                                                                                 | From `main` only, in the `production` environment: typecheck and test the relay, then `wrangler deploy` (needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`)                                                     |
| `release-please.yml` | push to `main`, manual                                                                 | Release PR, tags, GitHub Releases                                                                                                                                                                                      |
| `eas-build.yml`      | manual                                                                                 | Android on EAS cloud; iOS on GitHub's `xcode-27` runner with `eas build --local`                                                                                                                                       |
