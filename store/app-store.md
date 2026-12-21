# App Store listing (App Store Connect)

The **Store metadata** workflow sends the description, promotional text, keywords, name,
subtitle, URLs, categories and review details to App Store Connect from
`apps/mobile/store.config.json` (see [Pushing this listing](#pushing-this-listing)). When you edit
copy, edit that file and this one together: a test compares the description and promotional text.
A first version has no What's New. Limits come from Apple's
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

Apple says the support URL "must lead to actual contact information". The support page uses
`support@sightroute.app`, which forwards to the owner's inbox (Cloudflare Email Routing, tested
2026-12-21). The `github.io/sightroute` URLs carry the repository's name. Store URLs can be
changed later, so move them to the project's own domain once it exists (see
`docs/owner-setup.md`, step 1).

Navigation is a real App Store category: "Apps that provide information to help a user travel to
a physical location" ([App Store categories](https://developer.apple.com/app-store/categories/)).

## Version information

### Promotional text (can be changed without a new build)

```text
Camera alerts, Privacy routes, trips with stops, speed limits and CarPlay. Know what's on your road, in English or Spanish. No account, no ads, no tracking.
```

Count: 156 / 170.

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
• See mapped automated license plate readers (ALPRs), speed cameras and red-light cameras on a light or dark map.
• Tap a camera to see its type, which way it faces, who operates it when OpenStreetMap says, and its source.
• Turn on the camera heat map to see where mapped cameras cluster when zoomed out.
• Search for an address, a place or a business by name.

A HEADS-UP, NOT A DISTRACTION
• A short chime, a spoken line such as "License plate camera ahead, 500 feet", and a gentle vibration.
• Alerts work with or without a route. Just drive: with the map open, alerts start on their own and stop when you park.
• Where the map records which way a camera faces, cameras pointing across your road stay quiet.
• Choose the alert distance and which camera types alert you.
• A speed limit sign shows the posted limit, on a route or without one, where map data has it.

PRIVACY ROUTES
• Plan a route with as few plate-reader cameras as possible, within a sensible detour.
• Compare route options side by side, with time and camera counts.
• Add up to 3 stops to a trip.
• If a camera can't be avoided, Sightroute tells you plainly.

TURN-BY-TURN NAVIGATION
• Voice guidance, a clear maneuver banner, arrival time and distance left.
• Automatic rerouting that keeps your Privacy route choice.
• During a trip, guidance and alerts keep going with the screen off or another app in front.
• If one routing or search service is busy, a backup is tried.

IN THE CAR AND AT A GLANCE
• CarPlay: the map, destination search, route choices and turn-by-turn with camera warnings.
• Your trip on the Lock Screen and Dynamic Island, with optional camera alerts on the Lock Screen and Apple Watch.
• Siri and Shortcuts: start a drive or a Privacy route home.
• Home Screen and Lock Screen widgets.

MADE TO BE READABLE
• English and Spanish.
• Optional shape-coded camera pins and extra-large guidance text. Text follows your phone's text size.
• Adapts to iPhone Duo, with a side panel when open.

PRIVATE BY DESIGN
• No account. No ads. No analytics. Nothing sold.
• Camera alerts are worked out on your iPhone. Your location is not sent anywhere for them.
• For search, routing and speed limits, your phone sends only the route points you request, the text you search for, your location rounded to about 1 km for nearby results and, for the speed limit sign without a route, your last few positions. They pass through our relay, which keeps no logs, to the service that answers. We never sell them or use them for anything else, and keep nothing that ties them to you: identical searches may be answered from a shared cache for up to an hour.
• Favorites, recent searches and settings stay on your phone, and you can clear them in Settings.
• Location access is "While Using the App" only. Sightroute never asks for "Always".

OPEN DATA, OPEN SOURCE
• Camera locations come from OpenStreetMap, the free map anyone can edit, refreshed nightly. Spot a missing camera? Add it and everyone benefits.
• Map data © OpenStreetMap contributors. Map tiles by OpenFreeMap.
• Sightroute's code is open source under the Apache 2.0 license.

Sightroute is free, with no in-app purchases. US only for now.

Camera data is community-mapped and may be incomplete or out of date. Always follow traffic laws and keep your eyes on the road.
```

Count: 3,469 / 4,000 characters.

## Pushing this listing

Run **Actions → Store metadata → Run workflow** on `main`. Steps, secrets and what stays manual
are in [docs/release.md](../docs/release.md#app-store-listing-eas-metadata).

Before you submit, test on a device the features that have not run on one: CarPlay, the Live
Activity, Siri and Shortcuts, the widgets and background alerts (`docs/carplay.md`,
`docs/live-activity.md`, `docs/shortcuts-and-widgets.md`). The description claims them because the
TestFlight build of 2026-12-21 had all four build flags on. Remove a bullet if a build leaves one
out or it doesn't work.

## Age rating questionnaire

Apple's current questionnaire ([age ratings values and definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions))
asks about in-app controls, capabilities, mature themes, medical or wellness topics, sexuality or
nudity, violence and chance-based activities. Answer it by hand in App Store Connect (App
Information, Age Rating): EAS Metadata can't send Apple's newer questions ("socialMedia" was
refused on 2026-12-21), so `store.config.json` leaves it out. Answer as follows; the result is
**4+**.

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
