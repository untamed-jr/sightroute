# App Store listing (App Store Connect)

Copy and paste these fields into App Store Connect. Limits come from Apple's
[app information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information)
and [platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)
reference pages (checked 2026-12-18). The character counts below were measured with a script;
re-check them if you edit the copy.

**Before you submit, check every claim against the build you are submitting.** In particular,
background behavior (alerts and guidance with the screen off or another app in front, during a
trip) is implemented but had not been run on a phone when this was written
(`docs/background-location.md`, "Not verified on a device"), and the half-folded iPhone Duo
layout is marked best-effort in the plan. Test both on a device, and remove a bullet rather than
ship a claim the build can't keep.

## Rules this copy follows

- **Framing is privacy and awareness.** Nothing about tickets, police, checkpoints, "evading" or
  "beating" anything. The app shows mapped, fixed camera infrastructure from OpenStreetMap.
- **No trademarks of others.** "Flock", "DeFlock" and other company or app names do not appear in
  the name, subtitle, keywords or screenshots. Apple's keyword field rule says "Names of other apps
  or companies aren't allowed", and
  [guideline 2.3.7](https://developer.apple.com/app-store/review/guidelines/#2.3.7)
  forbids packing metadata with "trademarked terms, popular app names, pricing information, or
  other irrelevant phrases". [Guideline 5.2.1](https://developer.apple.com/app-store/review/guidelines/#5.2.1)
  forbids using third-party trademarks without permission.
- **No prices in the name, subtitle or screenshots** (2.3.7). The description may say the app is
  free, because that is a plain fact about the product rather than a ranking trick.
- **No absolute claims.** "Mapped" or "known" cameras, never "all cameras".

## App information

| Field              | Value                                                                                                      | Limit / count |
| ------------------ | ---------------------------------------------------------------------------------------------------------- | ------------- |
| Name               | `Sightroute`                                                                                               | 10 / 30       |
| Subtitle           | `Camera alerts, Privacy routes`                                                                            | 29 / 30       |
| Bundle ID          | `app.sightroute`                                                                                           |               |
| SKU                | `sightroute-ios`                                                                                           |               |
| Primary category   | Navigation                                                                                                 |               |
| Secondary category | Travel                                                                                                     |               |
| Content rights     | Contains third-party content (OpenStreetMap data, ODbL; OpenFreeMap tiles) and we have the right to use it |               |
| Price              | Free                                                                                                       |               |
| Availability       | United States only (the camera dataset and routing are US-only)                                            |               |
| Age rating         | 4+ (answers below)                                                                                         |               |
| Privacy policy URL | `https://untamed-jr.github.io/sightroute/privacy.html`                                                     |               |
| Support URL        | `https://untamed-jr.github.io/sightroute/support.html`                                                     |               |
| Marketing URL      | `https://untamed-jr.github.io/sightroute/`                                                                 |               |
| Copyright          | `2026 [LLC legal name]`                                                                                    |               |

Apple says the support URL "must lead to actual contact information". The support page uses the
placeholder `support@sightroute.app`. **Before submitting, replace it with an address that
receives mail.** The `github.io/sightroute` URLs carry the repository's name. Store URLs can be
changed later, so move them to the project's own domain once it exists (see
`docs/owner-setup.md`, step 1).

Navigation is a real App Store category: "Apps that provide information to help a user travel to
a physical location" ([App Store categories](https://developer.apple.com/app-store/categories/)).

## Version information

### Promotional text (can be changed without a new build)

```text
See license plate readers, speed and red-light cameras on your drive, get a calm heads-up before each one, and plan Privacy routes. No account, no ads, no tracking.
```

Count: 164 / 170.

### Keywords

```text
alpr,license plate,plate reader,camera alert,speed camera,red light,privacy,navigation,gps,route,map
```

Count: 100 / 100 bytes. Notes:

- Separated by commas with no spaces. Spaces after commas waste bytes.
- The app name is left out; Apple already searches by app and company name.
- No company or app names (for example no "Flock", no other navigation apps).
- No "police", "speed trap", "ticket" or "checkpoint". They would misdescribe the app and invite
  a [guideline 1.4.4](https://developer.apple.com/app-store/review/guidelines/#1.4.4)
  question.

### Description

```text
Sightroute is a calm, modern map for everyday drivers that shows where cameras are, gives you a heads-up as you approach them, and can plan routes that keep your trips more private.

KNOW WHAT'S ON YOUR ROUTE
• See automated license plate readers (ALPRs), speed cameras and red-light cameras on a clean light or dark map.
• Tap any camera to see its type, which way it faces, who operates it when OpenStreetMap says, and where the information came from.
• A small badge shows how many mapped cameras are within about a mile.

A HEADS-UP, NOT A DISTRACTION
• A short chime, a spoken line such as "License plate camera ahead, 500 feet", and a gentle vibration as you approach a camera.
• Alerts work with or without a route. Tap Drive and just go.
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

BUILT FOR FOLDABLES
• Adapts to iPhone Duo: the map plus a side panel when open, and the map above guidance when half-folded where the system supports it.
• Nothing you need to tap sits on the fold.

PRIVATE BY DESIGN
• No account. No ads. No analytics. Nothing sold.
• Camera alerts are worked out on your iPhone. Your location is not sent anywhere for them.
• Only the points of a route you request, the text you search for, your location rounded to about 1 km for nearby places and, for the speed limit sign when you drive without a route, your last few positions leave your phone. They pass through our relay, which keeps no logs, and on to the routing service. We never sell them or use them for anything else, and keep nothing that ties them to you: identical searches may be answered from a shared cache for up to an hour.
• Favorites, recent searches and settings stay on your phone, and you can clear them in Settings.
• Location access is "While Using the App" only. Sightroute never asks for "Always".

OPEN DATA, OPEN SOURCE
• Camera locations come from OpenStreetMap, the free map anyone can edit, and are refreshed nightly. Spot a missing camera? Add it to OpenStreetMap and everyone benefits.
• Map data © OpenStreetMap contributors. Map tiles by OpenFreeMap.
• Sightroute's code is open source under the Apache 2.0 license.

Sightroute is free, with no in-app purchases and no catch. US only for now.

Camera data is community-mapped and may be incomplete or out of date. Always follow traffic laws and keep your eyes on the road.
```

Count: 2,977 / 4,000 characters.

### What's New (first release)

```text
First release. See cameras on the map, get alerts as you approach them, and plan Privacy routes.
```

## Age rating questionnaire

Apple's current questionnaire ([age ratings values and definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions))
asks about in-app controls, capabilities, mature themes, medical or wellness topics, sexuality or
nudity, violence and chance-based activities. Answer as follows; the result is **4+**.

| Section                 | Item                                                        | Answer | Why                                                                                               |
| ----------------------- | ----------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------- |
| In-app controls         | Parental controls                                           | No     |                                                                                                   |
|                         | Age assurance                                               | No     | No accounts.                                                                                      |
| Capabilities            | Unrestricted web access                                     | No     | There is no in-app browser. Links (OpenStreetMap editor, website, privacy policy) open in Safari. |
|                         | User-generated content                                      | No     | Camera reports go to OpenStreetMap outside the app.                                               |
|                         | Social media                                                | No     |                                                                                                   |
|                         | Messaging and chat                                          | No     |                                                                                                   |
|                         | Shared location                                             | No     | Location is never shared with other people.                                                       |
|                         | Advertising                                                 | No     |                                                                                                   |
| Mature themes           | Profanity, horror, alcohol/tobacco/drugs, dating            | None   |                                                                                                   |
| Medical or wellness     | Medical or treatment information; health or wellness topics | None   |                                                                                                   |
| Sexuality or nudity     | All items                                                   | None   |                                                                                                   |
| Violence                | All items, including guns or other weapons                  | None   |                                                                                                   |
| Chance-based activities | Gambling, simulated gambling, contests, loot boxes          | None   |                                                                                                   |

## Other App Store Connect answers

- **Export compliance:** the app only uses the system's standard HTTPS. `app.config.ts` sets
  `ITSAppUsesNonExemptEncryption` to `false` (`ios.config.usesNonExemptEncryption`), so App Store
  Connect does not ask per build.
- **Sign-in required:** No. See `store/review-notes.md`.
- **App Privacy:** see `store/privacy-labels.md`.
- **Screenshots:** see `store/screenshots.md`.
- **iPhone Duo:** Apple shows a "Made for iPhone Duo" badge when iPhone Duo screenshots are
  supplied, and says they "will be required for any app using the iOS 27.1 SDK or later" starting
  in April 2027.
