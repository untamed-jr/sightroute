# Privacy data flows

Status: checked against the code on 2026-12-18 (updated the same day for the switch from Stadia Maps to Geoapify). Source of truth for the privacy policy (`site/privacy.html`), the App Store privacy answers and the Google Play Data Safety form. If the code changes any flow below, update this file and the policy in the same pull request.

Sources: the design spec (`docs/superpowers/specs/2026-12-18-camera-aware-navigation-app-design.md`, sections 5 and 10a), the code in `workers/relay` and `apps/mobile`, and `docs/background-location.md`. Where they disagree, the code wins. Re-check this file against the code before each release.

## Principles

- No accounts, no sign-in, no user IDs, no device IDs, no advertising IDs.
- No analytics, ads, crash-reporting SDKs, remote config or third-party tracking code, in the app or on the website.
- Camera alerts are computed on the phone. Your location is never sent anywhere to produce an alert.
- Anything you save (settings, Home, Work, recent searches) is stored on the phone only and can be cleared in Settings.
- Our own server, the relay, stores nothing and logs nothing.
- We never sell or share personal information for advertising.

We still talk to servers, like any map app. The table below lists every network request the app makes. (The relay can also look up the address of a point, but the app has no feature that sends one today, so that flow is not listed. If it is added, add it here and to the privacy policy first.)

## Network flows

| #   | What leaves the phone                                                                                                                                                                  | When                                                           | Goes to                                                          | What the recipient sees                                                                                                                                                                                                                                                                                                                                                             | Stored by us |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1   | Route start, destination and any waypoints (coordinates). The start is normally your current location. A Privacy route also sends the positions of the public cameras to steer around. | When you preview a route, start navigation or are rerouted     | Our relay (Cloudflare Worker), then Geoapify (routing processor) | Relay: your IP address, used only as a SHA-256 hash in memory for rate limiting. Geoapify: the coordinates (6 decimal places, about 10 cm; they are the trip) and the camera points (5 decimal places), plus our API key. Requests reach Geoapify from Cloudflare, not from your IP address. Geoapify keeps request data for successful requests generally no longer than 24 hours. | No           |
| 2   | Search text you type, plus the map centre rounded to 0.01° (about 1 km) to rank nearby results                                                                                         | While you search (autocomplete after 3 characters, debounced)  | Our relay, then Geoapify (geocoding processor)                   | Relay: your IP address, as an in-memory hash only. Geoapify: the text, the rounded map centre and a US country filter, kept as for flow 1.                                                                                                                                                                                                                                          | No           |
| 3   | Requests for map tiles, fonts and icons for the area on screen                                                                                                                         | Whenever the map is shown                                      | OpenFreeMap (`tiles.openfreemap.org`), directly                  | Your IP address and which map tiles you load, which reveals the areas you look at. While the map follows you during a drive, that includes roughly where you are. Standard request headers such as the user agent.                                                                                                                                                                  | No           |
| 4   | A request for the nationwide camera dataset and its manifest. The file is the same for everyone and covers the whole US, so it reveals nothing about where you are.                    | Each time the app starts, and when you tap Refresh in Settings | GitHub Pages (`untamed-jr.github.io`), directly                  | Your IP address and standard request headers.                                                                                                                                                                                                                                                                                                                                       | No           |
| 5   | Nothing, unless you choose to open a link (website, privacy policy, OpenStreetMap editor to report a missing camera, donation page)                                                    | When you tap the link                                          | Your browser, then that site                                     | Whatever that site normally collects, under its own policy.                                                                                                                                                                                                                                                                                                                         | No           |

Two driving features add no flow:

- With the speed limit sign on (Settings → Driving), flow 1 also carries a yes/no flag asking for speed limits along the route. It says nothing about you; Geoapify answers with road attributes for the same route.
- **Share arrival time** builds one line of text on the phone ("I'm on my way to …, arriving around …") and hands it to the system share sheet. The app sends nothing; the text goes only where you choose to send it, with no link and no live location.

### The relay

- Runs on Cloudflare Workers as the Worker `sightroute-relay` (`sightroute-relay.<account>.workers.dev`; `TODO(owner)`: the final URL depends on the Cloudflare account subdomain or a custom domain; until then the app's built-in address is a placeholder and `EXPO_PUBLIC_RELAY_URL` must be set).
- Geoapify still receives the route points and search text, but not who sent them: it sees a Cloudflare address. The relay turns the app's request into Geoapify's format, so Geoapify gets only the coordinates, units, language and fixed options, not the app's full request body.
- Geoapify's [privacy policy](https://www.geoapify.com/privacy-policy/) says it stores each API request (its parameters, headers, the caller's IP address, which for us is Cloudflare's, and a timestamp) for access control and usage counting, and that data for successful requests is generally held for no longer than 24 hours. It may also log IP addresses when a request fails, to troubleshoot.
- Requires the header `X-Sightroute-Client`. This is one shared token built into every copy of the app. It identifies the app, not you.
- Builds a fresh upstream request with only an allow-list of fields, the header `accept` and our own `apiKey`. Your IP address, user agent, language, cookies, the app token and all other client headers are dropped before the request goes to Geoapify. Waypoint labels such as names and streets are dropped too.
- Rounds the search bias to 2 decimal places (and, for the unused address-lookup endpoint, points to 4 decimal places, about 11 m). Route points are sent at 6 decimal places, the precision the app uses, and camera points to avoid at 5. Limits search text to 200 characters and route bodies to 32 KB.
- Rate-limits with the Workers Rate Limiting binding (180 requests per minute per client). The key is a SHA-256 hash of the IP address, held in memory at the Cloudflare location for the 60-second window and never written anywhere. A hash is pseudonymous, not anonymous.
- Has Workers logs, observability and Logpush turned off, and contains no logging statements.
- Responds with `cache-control: no-store`.
- Cloudflare operates the network the relay runs on and processes connection data (such as IP addresses) to deliver and protect traffic, under its own privacy policy. We do not enable any Cloudflare feature that records request contents for us.

### Processors and third parties

| Party       | Role                                                    | Data                                                      | Policy                                                                                |
| ----------- | ------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Geoapify    | Processor for routing and search                        | Flows 1 and 2, without your IP address                    | https://www.geoapify.com/privacy-policy/                                              |
| Cloudflare  | Hosts the relay                                         | Your IP address and the request in transit                | https://www.cloudflare.com/privacypolicy/                                             |
| OpenFreeMap | Map tile host                                           | Flow 3: IP address and tile requests                      | https://openfreemap.org/privacy/                                                      |
| GitHub      | Hosts the camera dataset and the website (GitHub Pages) | Flow 4 and website visits: IP address and request headers | https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement |

We do not control how long these providers keep their own operational logs. The privacy policy links to each one rather than making promises on their behalf.

## Stays on the phone

| Data                                                                | Where                                                                               | How to remove                                                          |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Precise location (GPS)                                              | Memory, while the app is in use                                                     | Not stored. Location permission is "While Using" only, never "Always". |
| Camera alerts, distance checks, route matching                      | Computed in memory                                                                  | Not stored                                                             |
| Settings (units, theme, alert and map-layer options, Privacy route) | AsyncStorage, key `sightroute.settings.v1`                                          | Settings, then reset, or uninstall                                     |
| Home, Work and up to 20 recent searches                             | AsyncStorage                                                                        | Settings, then "Clear recent searches & favorites", or uninstall       |
| Camera dataset (public OpenStreetMap data)                          | App files: the copy built into the app, plus the newest download in the app's cache | Uninstall (the OS may also clear the cache)                            |
| Voice prompts                                                       | Generated by the phone's text-to-speech                                             | Not stored                                                             |

- Background location runs only during an active drive or navigation session that you start, and only with "While Using" permission. iOS shows the location indicator; Android shows a persistent notification ("Sightroute is guiding your trip" or "Camera alerts are on"). Nothing is written to disk.
- Alerts are a card, a chime, a spoken line and a vibration made by the app on the phone. They are not notifications. The only notification the app shows is the Android trip notification above, and on Android 13 and later the app asks once, at the start of a trip, for permission to show it (`POST_NOTIFICATIONS`). The app does not register for push notifications.
- The camera list is refreshed when the app starts and when you tap Refresh in Settings. The app runs no background fetch.

## Permissions the app declares

From `apps/mobile/app.config.ts`, checked with `expo prebuild`. Details and the reasons are in `docs/background-location.md`.

| Platform | Declared                                                                                                                                                                | Explicitly not declared                                                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS      | Location "When In Use" only (`NSLocationWhenInUseUsageDescription`). Background modes: exactly `location` and `audio`.                                                  | "Always" location, microphone, motion, temporary full accuracy, the `fetch` background mode                                                                               |
| Android  | `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS` (asked once, at trip start, on Android 13+) | `ACCESS_BACKGROUND_LOCATION`, `RECORD_AUDIO`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` (all blocked) |

- The iOS `location` mode keeps location updates coming during a trip you start. The `audio` mode lets the alert chime and spoken guidance play while the screen is off or another app is in front.
- Android's foreground service has the type `location` only. There is no media-playback service.

## Outside the app

- **App stores.** Apple and Google may give us aggregated install statistics, and crash reports from people who chose to share them with developers in their device settings. These come under Apple's and Google's own policies. We add no SDK for this.
- **Website.** `untamed-jr.github.io/sightroute/` is static HTML with no cookies, scripts, analytics, external fonts or third-party requests. GitHub, as host, receives visitors' IP addresses.
- **Email.** If you email support, we receive your address and message, and use them only to reply.
- **Donations.** Optional and handled entirely by a third-party platform (not chosen yet). We never see card details.

## What this means for the store forms

Changed with the move from Stadia Maps to Geoapify (2026-12-18): Geoapify says it generally keeps data for successful requests for no longer than 24 hours, so the answers below take the conservative reading. The reasoning is in the two store files.

- **App Store privacy label:** "Data Not Linked to You": Location (Precise Location) and Search History, for App Functionality, not used for tracking. Route endpoints and search text are sent to a service provider only to fulfil the request the user made, and nothing that identifies the user travels with them, but the provider generally keeps them for up to 24 hours, longer than Apple's "real time".
- **Google Play Data Safety:** location (precise) and search text are collected, optional, for app functionality, not shared (Geoapify is a service provider), and **not** "processed ephemerally". Data is encrypted in transit (HTTPS). We retain nothing, so no deletion request flow is needed, but describe the on-device clear option.
- Verify the wording against Apple's and Google's current definitions before each submission (see `store/privacy-labels.md` and `store/data-safety.md`).

## Open items

- `TODO(owner)`: support email (placeholder `support@sightroute.app`), donation platform, legal entity name and address.
- Re-verify flows 1 and 2 against `workers/relay`, and flows 3 and 4 against `apps/mobile`, before each release. On 2026-12-18 flows 1 to 4 were read in the code; nothing has been run on a device yet.
