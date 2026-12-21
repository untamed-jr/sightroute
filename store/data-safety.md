# Google Play Data safety form (Play Console → Policy → App content → Data safety)

Google's form works differently from Apple's label. Data that leaves the device must be **entered
in the form even when it is only processed ephemerally**. Data that is processed ephemerally is
then **not shown** in the store listing's Data safety section. The answers below enter the two
data types the relay passes on. The routing provider, Geoapify, generally keeps data for successful
requests for up to 24 hours, so they are **not** marked ephemeral, and the listing will show location and search
history as collected (optional, for app functionality) and no data shared. The data flows are
described in `docs/privacy-data-flows.md`.

Until 2026-12-18 this page marked both types ephemeral, on the condition that the provider did not
keep request content. The switch from Stadia Maps to Geoapify settled that condition the other
way (see the last section).

Source: Google's [Data safety help page](https://support.google.com/googleplay/android-developer/answer/10787469),
read 2026-12-18.

## Google's definitions that decide this

- **Collect:** "'Collect' means transmitting data from your app off a user's device."
- **Ephemeral processing:** "accessing and using it while the data is only stored in memory and
  retained for no longer than necessary to service the specific request in real-time." Google
  says such data "needs to be included in your form response" but "will not be disclosed in your
  app's Data safety section on Google Play". Data used for advertising or profiling never counts
  as ephemeral.
- **Sharing:** "'Sharing' refers to transferring user data collected from your app to a third
  party." It excludes transfers to a **service provider**, an entity "that processes it on behalf
  of the developer" under the developer's instructions.
- **Not in scope:** data "only processed locally on the user's device and not sent off device",
  and end-to-end encrypted data.
- **Location:** approximate means "an area greater than or equal to 3 square kilometers"; precise
  means "an area less than 3 square kilometers". Rounding to 0.01° (about 1.1 km × 0.9 km in the
  US) is still **precise** under Google's definition, even though Apple would call it coarse.

## Answers

### Data collection and security

| Question                                                              | Answer                                                                        | Reasoning                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does your app collect or share any of the required user data types?   | **Yes**                                                                       | Route endpoints and search text leave the device through the relay, and the provider generally keeps them for up to 24 hours.                                                                                                                                                                                                                   |
| Is all of the user data collected by your app encrypted in transit?   | **Yes**                                                                       | The app talks to the relay, OpenFreeMap and GitHub Pages over HTTPS only; the relay calls Geoapify, and when it is busy openrouteservice or LocationIQ, over HTTPS.                                                                                                                                                                             |
| Which account creation methods does your app support?                 | **My app does not allow users to create an account**                          | No accounts.                                                                                                                                                                                                                                                                                                                                    |
| Do you provide a way for users to request that their data is deleted? | **No** (or the "data is not retained" explanation if Play Console offers one) | We retain nothing about the user off the device (the relay's shared search cache keeps search text and a rounded area for at most an hour, not linked to anyone), and Geoapify says it generally keeps data for successful requests for no longer than 24 hours. On-device data can be cleared in Settings → Clear recent searches & favorites. |

### Data types

Mark these two types as collected. Leave every other type unchecked.

**Location → Precise location**

| Question                            | Answer                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Collected / shared                  | Collected: Yes. Shared: **No** (the relay, Geoapify, TomTom for the business-search fallback and, when Geoapify is busy, openrouteservice and LocationIQ are service providers working on our instructions).                                                                                                                                                                                     |
| Is this data processed ephemerally? | **No** (Geoapify generally keeps data for successful requests for up to 24 hours)                                                                                                                                                                                                                                                                                                                |
| Is collection required or optional? | **Optional**: only sent when the user asks for a route, for nearby places or a business by name (then rounded to about 1 km), or, with the speed-limit sign on (it can be turned off), as a short trace of the last few positions during a trip with no route to read the limit from (Drive mode, off route), at most every 20 s while moving. The map, camera layer and alerts work without it. |
| Why is it collected?                | **App functionality**                                                                                                                                                                                                                                                                                                                                                                            |

**App activity → In-app search history** ("Information about what a user has searched for in
your app")

| Question                            | Answer                                                        |
| ----------------------------------- | ------------------------------------------------------------- |
| Collected / shared                  | Collected: Yes. Shared: **No** (service providers, as above). |
| Is this data processed ephemerally? | **No** (as above)                                             |
| Is collection required or optional? | **Optional**: search is a feature the user chooses to use.    |
| Why is it collected?                | **App functionality**                                         |

### Not collected (why each other type is unchecked)

- **Live GPS location used for alerts and guidance:** processed only on the device, so it is out
  of scope. This includes location updates the app receives in the background during a trip
  (iOS `location` mode, Android location foreground service): they are never sent anywhere for
  alerts or guidance. The one exception is the speed-limit trace (2026-12-21): with the sign on
  and no route to read the limit from, the last 3 to 6 positions (about 1 m precision), headings
  and the seconds between them go through the relay to Geoapify's Map Matching to look up the
  road's limit. That is already covered by **Precise location** above (collected, not shared,
  optional, App functionality, not ephemeral since Geoapify may keep it up to 24 hours), so no
  answer changes. Business-name search (sent only when a search found no business) is the same
  search text and rounded location, covered by the two types above. Offline speed-limit packs
  (flow 8 in `docs/privacy-data-flows.md`) send no location: only which state's pack to download,
  to our own relay, which keeps nothing; the speed-limit lookup in them runs on the phone. No
  answer changes.
- **Favorites, recent searches, settings:** stored only on the device. Stops added to a trip are
  kept in memory only, never saved, and are sent only as route points (covered by Precise
  location above).
- **The app's language** (English or Spanish) travels with route requests, and with search and
  nearby-places requests when Spanish is in use, so Geoapify answers in it. It is the app's own
  setting, not the phone's language list or region, and is not a Data Safety data type; it adds
  no answer beyond the two types above.
- **Device or other IDs, app info and performance (crash logs, diagnostics), app interactions,
  personal info, financial info, messages, photos, contacts, calendar, health, files, audio:**
  the app has no crash reporter, analytics or advertising ID, and never reads these.
- **Permissions are not data collection.** The manifest declares fine and coarse location, the
  location foreground service and `POST_NOTIFICATIONS` (asked once, at trip start on Android 13+,
  so the trip notification is visible). `expo-network` adds the install-time (never asked)
  `ACCESS_NETWORK_STATE` and `ACCESS_WIFI_STATE`, used only to tell Wi-Fi from cellular before an
  automatic speed-limit pack download; nothing about the network is sent anywhere. Background location, microphone, overlay and storage
  permissions are blocked in `app.config.ts`, as is `RECEIVE_BOOT_COMPLETED`, which
  `expo-notifications` would add: the app schedules nothing for later. That library is not
  linked into the Android app at all, so it carries no Firebase Cloud Messaging code. The Lock Screen and Apple
  Watch camera alerts are an iPhone-only, opt-in setting; they are local notifications made on
  the phone and send nothing anywhere, so they change no answer here.
- **Reports sent to OpenStreetMap (decision 2026-12-20: no change to the answers above).** The
  user taps "Send to OpenStreetMap" after an explainer that says the note and its location are
  public and anonymous. The phone sends it directly to OpenStreetMap; it never reaches us or the
  relay. Google excludes transfers the user initiates with a reasonable expectation from "sharing"
  and we collect nothing, so location stays "collected: yes (route points only), shared: no". If
  Play review disagrees, declare precise location as **shared** with purpose App functionality,
  optional. The privacy policy and `docs/privacy-data-flows.md` (flow 6) disclose it, including that
  OpenStreetMap sees the user's IP address.
- **IP address seen by OpenFreeMap and GitHub Pages:** these are ordinary web requests for
  public files (map tiles and the nationwide camera dataset). We receive nothing, and OpenFreeMap
  says its access logs hold "No IP addresses and no URLs". The privacy policy discloses both.

## Condition behind these answers

"Processed ephemerally" would need the relay to keep no logs (it keeps none) **and** the provider
not to retain request content. [Geoapify's privacy policy](https://www.geoapify.com/privacy-policy/)
(read 2026-12-18) says it stores each request's body, headers, IP address (for us, Cloudflare's)
and timestamp for access control and usage counting, and that data for successful requests is
"generally" held for no longer than 24 hours. That is longer than "necessary to service the
specific request in real-time", so both types are answered **not** ephemeral. Geoapify processes
the data on our behalf to serve our requests, which fits Google's service provider exemption, so
the data is still **not shared**. If Geoapify confirms in writing that request content is not
kept beyond serving the request, the answers can go back to "processed ephemerally: Yes".

The relay's shared search cache (2026-12-21) also keeps search text, or a category, and an area
rounded to about 1 km for up to an hour, with nothing that identifies who searched, so identical
searches don't spend Geoapify credits again. It changes no answer above (search history and
approximate location are already declared collected, not ephemeral and not shared), but it is one
more reason "processed ephemerally" stays **No** even if Geoapify's retention changes.

The backup providers (2026-12-21) change no answer either. When Geoapify is busy (out of credits,
an error or a timeout), the relay sends the same route to openrouteservice (HeiGIT gGmbH, Germany)
and the same search, including business-name search, to LocationIQ (Unwired Labs; its US region, autocomplete from its nearest data centre),
rebuilt the same way, without the user's IP address or any identifier. They process the data on
our behalf only to serve that request, like Geoapify, so it stays **not shared**, and since
[LocationIQ's privacy policy](https://locationiq.com/privacy) states no retention period and
HeiGIT's could not be read yet (`TODO(owner)`), "processed ephemerally" stays **No**. Category
search and speed limits have no backup. The encryption answer also covers them: the relay calls
both over HTTPS.

Business search (2026-12-21) changes no answer. Business names are looked up in our own copy of
Overture Maps Places, hosted with the relay, so no third party sees most of them. When that copy
finds too little, after typing pauses or on Search, the relay sends the search text, the point
rounded to about 1 km, the US filter and the language to TomTom (TomTom International B.V.,
Netherlands), without the user's IP address or any identifier, over HTTPS. TomTom processes it on
our behalf only to answer that search, so it stays **not shared**; its answers are not kept by the
relay or the app. Its retention could not be read yet (`TODO(owner)`), so "processed ephemerally"
stays **No**.
