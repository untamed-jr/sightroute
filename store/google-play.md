# Google Play listing (Play Console)

Copy and paste these fields into Play Console → **Grow users → Store presence → Main store
listing**. Checked against Google's
[Metadata policy](https://support.google.com/googleplay/android-developer/answer/9898842) and
[preview assets guide](https://support.google.com/googleplay/android-developer/answer/9866151)
on 2026-12-18. Counts were measured with a script; re-check them if you edit the copy.

**Before you submit, check every claim against the build you are submitting.** Background
guidance and alerts during a trip are implemented but had not been run on a phone when this was
written (`docs/background-location.md`, "Not verified on a device"), and the Android items need an
emulator or a tester. Remove a line rather than ship a claim the build can't keep.

## Rules this copy follows

- Privacy and awareness framing only: nothing about tickets, police, checkpoints, "evading" or
  "beating" anything.
- Google's Metadata policy: the title is 30 characters or fewer; no emoji, all caps or repeated
  special characters; no ranking claims ("#1", "best"); no unattributed testimonials; no
  repetitive or unrelated keywords; no other brands' names or logos without permission. So no
  "Flock", "DeFlock" or other app names anywhere in the listing.
- No promotional price text in the title or short description.

## Listing text

| Field                               | Value                                                                               | Count   |
| ----------------------------------- | ----------------------------------------------------------------------------------- | ------- |
| App name                            | `Sightroute: Private Navigation`                                                    | 30 / 30 |
| Default language                    | English (United States) – en-US                                                     |         |
| App or game                         | App                                                                                 |         |
| Free or paid                        | Free                                                                                |         |
| Category                            | Maps & Navigation                                                                   |         |
| Tags (pick up to 5 in Play Console) | Navigation, Maps, Driving, GPS, Privacy (use whatever Play offers closest to these) |         |

If you prefer the bare name, `Sightroute` alone also works. It must match the name users see
under the icon closely enough not to mislead.

### Short description

```text
See plate-reader, speed & red-light cameras ahead. Privacy routes. No tracking.
```

Count: 79 / 80.

### Full description

```text
Sightroute is a calm, modern map for everyday drivers. It shows where cameras are, gives you a heads-up as you approach them, and can plan routes that keep your trips more private.

KNOW WHAT'S ON YOUR ROUTE
• See automated license plate readers (ALPRs), speed cameras and red-light cameras on a clean light or dark map.
• Tap any camera to see its type, which way it faces, who operates it when OpenStreetMap says, and where the information came from.
• A small badge shows how many mapped cameras are within about a mile.

A HEADS-UP, NOT A DISTRACTION
• A short chime, a spoken line such as "License plate camera ahead, 500 feet", and a gentle vibration as you approach a camera.
• Alerts work with or without a route. Just drive: with the map open, alerts start on their own and stop when you park.
• Alerts take the camera's facing direction into account, so cameras pointing across your road stay quiet.
• Choose the alert distance and which camera types alert you. What the map shows is a separate setting.

PRIVACY ROUTES
• Turn on Privacy route to plan a route with as few plate-reader cameras as possible, within a sensible detour.
• Route cards compare your options side by side, for example 24 min with 6 cameras, or 29 min with none.
• If a camera can't be avoided on a trip, Sightroute tells you plainly.

TURN-BY-TURN NAVIGATION
• Voice guidance, a clear maneuver banner, arrival time and distance left.
• Automatic rerouting if you leave the route, keeping your Privacy route choice.
• On a trip you start, guidance and alerts keep going with the screen off or another app in front.

MADE FOR FOLDABLES
• Adapts to foldables: the map plus a side panel when unfolded, and the map above guidance in tabletop posture.
• Nothing you need to tap sits on the fold.

PRIVATE BY DESIGN
• No account. No ads. No analytics. Nothing sold.
• Camera alerts are worked out on your phone. Your location is not sent anywhere for them.
• Only the points of a route you request, the text you search for, your location rounded to about 1 km for nearby places and, for the speed limit sign when you drive without a route, your last few positions leave your phone. They pass through our relay, which keeps no logs, and on to the routing service. We never sell them or use them for anything else, and keep nothing that ties them to you: identical searches may be answered from a shared cache for up to an hour.
• Favorites, recent searches and settings stay on your phone, and you can clear them in Settings.
• Location access is "While using the app" only. Sightroute never asks for "All the time".

OPEN DATA, OPEN SOURCE
• Camera locations come from OpenStreetMap, the free map anyone can edit, and are refreshed nightly. Spot a missing camera? Add it to OpenStreetMap and everyone benefits.
• Map data © OpenStreetMap contributors. Map tiles by OpenFreeMap.
• Sightroute's code is open source under the Apache 2.0 license.

Sightroute is free, with no in-app purchases and no catch. US only for now.

Camera data is community-mapped and may be incomplete or out of date. Always follow traffic laws and keep your eyes on the road.
```

Count: 2,957 / 4,000.

## Store settings and contact details

| Field          | Value                                                                            |
| -------------- | -------------------------------------------------------------------------------- |
| Email address  | `support@sightroute.app` **(placeholder: must receive mail before you publish)** |
| Website        | `https://untamed-jr.github.io/sightroute/`                                       |
| Phone          | Leave empty (optional)                                                           |
| Privacy policy | `https://untamed-jr.github.io/sightroute/privacy.html`                           |
| Countries      | United States only                                                               |

## Graphics

See `store/screenshots.md`: icon 512 × 512 (32-bit PNG with alpha, up to 1024 KB), feature
graphic 1024 × 500 (JPEG or 24-bit PNG, no alpha), and 2–8 phone screenshots.

## App content declarations (Policy → App content)

| Declaration                       | Answer                                                                                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Privacy policy                    | The URL above.                                                                                                                                              |
| Ads                               | No, the app does not contain ads.                                                                                                                           |
| App access                        | All functionality is available without special access (no login).                                                                                           |
| Content rating                    | IARC questionnaire, notes below.                                                                                                                            |
| Target audience                   | 18 and over (a driving app). Choosing an under-13 age group would bring in the Families policy, which does not fit.                                         |
| News app                          | No.                                                                                                                                                         |
| Data safety                       | See `store/data-safety.md`.                                                                                                                                 |
| Government app                    | No.                                                                                                                                                         |
| Financial features                | None.                                                                                                                                                       |
| Health                            | None.                                                                                                                                                       |
| Advertising ID                    | No, the app does not use an advertising ID. Check the merged manifest has no `com.google.android.gms.permission.AD_ID`.                                     |
| Foreground service permissions    | Location → use case **Navigation**. Details below. Declared: `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_LOCATION`.                                        |
| Location permissions (background) | Not needed: the app does not request `ACCESS_BACKGROUND_LOCATION` (it is in `blockedPermissions`).                                                          |
| Other permissions                 | `POST_NOTIFICATIONS` (asked once at trip start on Android 13+, for the trip notification). No microphone, overlay or storage permissions: they are blocked. |

### Foreground service declaration (location)

Android 14+ apps that use a foreground service type must declare it in Play Console with a
description, the user impact if it is deferred or interrupted, and a link to a video
([Google's requirements](https://support.google.com/googleplay/android-developer/answer/13392821)).
For the location type, pick the **Navigation** use case. Google's instruction for the video is to
"Show the user initiating active navigation or ride tracking."

- Submit this declaration only if the build you upload really ships the foreground service.
- **Description:** "During turn-by-turn navigation that the user starts, or Drive mode (camera
  alerts without a route), which the user starts or which starts while the app is open and the
  phone is moving at driving speed (a setting the user can turn off), a location foreground
  service keeps camera alerts and voice guidance running when the screen is off or another app is
  open. A persistent notification is shown ("Sightroute is guiding your trip" or "Camera alerts
  are on"), and the service stops when the user ends the trip or, for a Drive that started on its
  own, once the phone has been stopped for a few minutes. The app uses foreground location
  permission only."
- **Impact if deferred or interrupted:** "Guidance and camera alerts stop mid-drive. The driver
  would miss turn instructions and alerts while driving."
- **Video:** an unlisted YouTube video (30–60 s) recorded on the emulator: open the app, search a
  destination, tap Go, show the notification, lock the screen, and hear a voice instruction.

## Content rating (IARC questionnaire) notes

The questionnaire is filled in Play Console and produces ratings for every region. Choose the
category for apps that are not games, social, news or commercial streaming (the utility or "all
other app types" category). Expected answers:

- Violence, fear, sexuality, language, controlled substances, gambling, crude humor: **No** to all.
- Users can interact or exchange content with each other: **No**.
- Shares the user's current physical location with other users: **No**.
- Allows users to buy digital goods: **No**.
- Is a web browser or search engine: **No** (place search is a feature of a navigation app; links
  open in the system browser).

Expected result: the lowest rating in each region (for example ESRB Everyone, PEGI 3). If the
questionnaire wording differs from the above, answer what it asks; nothing in the app is
age-restricted.

## Testing before production

The owner's account is an **organization** account. Google's 12-tester, 14-day closed-test rule
is documented for personal accounts created after 13 November 2023
([Google's page](https://support.google.com/googleplay/android-developer/answer/14151465)).
Still, run internal testing, then a closed track, before production (see `docs/release.md`).
