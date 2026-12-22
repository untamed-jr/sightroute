# App Store privacy label (App Store Connect → App Privacy)

**Answer: "Yes, we collect data from this app"**, declaring only **Location → Precise Location**
and **Search History**, both for App Functionality, **not linked** to the user and **not used for
tracking**. The App Store then shows "Data Not Linked to You: Location, Search History".

Until 2026-12-18 this page recommended "Data Not Collected", on the condition that the routing
provider did not keep request content. The provider is now Geoapify, whose privacy policy says it
keeps request data for successful requests "generally" for no longer than 24 hours. That is longer
than "necessary to service the transmitted request in real time", so the conservative answer
above applies. The reasoning follows, so the answer can be re-checked whenever the app or the
provider changes.

Source: Apple's [App privacy details](https://developer.apple.com/app-store/app-privacy-details/)
page, read 2026-12-18. The data flows are described in `docs/privacy-data-flows.md`.

## Apple's definitions that decide this

- **Collect:** "'Collect' refers to transmitting data off the device in a way that allows you
  and/or your third-party partners to access it for a period longer than what is necessary to
  service the transmitted request in real time."
- **Not collected:** "Data that is processed only on device is not 'collected' and does not need
  to be disclosed."
- **Sent but not retained:** "if an authentication token or IP address is sent on a server call
  and not retained, or if data is sent to your servers then immediately discarded after servicing
  the request, you do not need to disclose this in your answers in App Store Connect."
- **Third-party partners** are "analytics tools, advertising networks, third-party SDKs, or other
  external vendors whose code you've added to your app." Sightroute adds no such code.
- **Precise vs coarse location:** precise is "the same or greater resolution as a latitude and
  longitude with three or more decimal places"; coarse is lower resolution than that.

## Every flow, and which of it is "collected"

| Data                                                                                                                                                                                                                                                                                           | Where it goes                                                                                                                                 | Kept?                                                                                                                                                                                                                                                                   | Collected under Apple's definition?                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live location (GPS fixes)                                                                                                                                                                                                                                                                      | Not for alerts: alerts, off-route checks and navigation progress run on the phone. Positions leave it only in the requests in the rows below. | Otherwise on the phone only, in memory during a drive                                                                                                                                                                                                                   | No: "processed only on device".                                                                                                                                                                                                                           |
| Route start, stops and destination (precise coordinates)                                                                                                                                                                                                                                       | App → our Cloudflare Worker relay → Geoapify (routing), or openrouteservice when Geoapify is busy                                             | The relay keeps nothing: no logs, no storage, Workers observability off; the client IP and headers are stripped before the upstream call. Geoapify keeps request data for successful requests generally no longer than 24 hours, for access control and usage counting. | **Yes, conservatively**: a vendor generally holds it for up to 24 hours. Not linked: no identifier, account or user IP travels with it.                                                                                                                   |
| Search text and map-center bias (bias rounded to 2 decimals, about 1 km)                                                                                                                                                                                                                       | App → relay → Geoapify (geocoding), or LocationIQ when Geoapify is busy                                                                       | The relay keeps the successful, non-empty answer in its shared Cloudflare edge cache for up to 1 hour (search text or category and the area rounded to about 1 km), not tied to who searched: no IP, hash, token or device detail. Otherwise as above.                  | **Yes, conservatively**, for the same reason. Not linked.                                                                                                                                                                                                 |
| Search text again as a business name, with the same bias, when a search found no business (`/v1/placename`)                                                                                                                                                                                    | App → relay → Geoapify (Places), or LocationIQ when Geoapify is busy                                                                          | The relay keeps the successful, non-empty answer in its shared Cloudflare edge cache for up to 1 hour (search text or category and the area rounded to about 1 km), not tied to who searched: no IP, hash, token or device detail. Otherwise as above.                  | **Yes, conservatively**, as Search History and (the rounded bias) Precise Location, already declared. Not linked.                                                                                                                                         |
| Search text as a business name, with the same bias (`/v1/business`), while typing and on Search                                                                                                                                                                                                | App → relay → our own copy of Overture Maps Places (no third party).                                                                          | Not cached by the relay.                                                                                                                                                                                                                                                | **Yes, conservatively**, as Search History and (the rounded bias) Precise Location, already declared. Not linked.                                                                                                                                         |
| Speed-limit trace: the last 3 to 6 positions (5 decimals, about 1 m), headings and the seconds between them, not the time of day. Only with the speed-limit sign on, during a trip, with no route to read the limit from (Drive mode, off route), moving over about 10 mph, at most every 20 s | App → relay → Geoapify (Map Matching)                                                                                                         | Same as above. The app keeps the answer in memory only while on that road.                                                                                                                                                                                              | **Yes, conservatively**, as Precise Location, already declared, for App Functionality. Not linked: nothing identifying travels with it. Not tracking. **No change to the answers.**                                                                       |
| Offline speed-limit packs: the list of states (once a day at most) and a state's pack by name, e.g. `texas.srsl`. Public OpenStreetMap data; no position, route or heading. Only with the speed-limit sign on (automatic downloads, or a tap in Settings)                                      | App → relay → our Cloudflare R2 storage                                                                                                       | Nothing kept: the relay serves the file and keeps only an in-memory IP hash for its rate limit, like every request.                                                                                                                                                     | **No.** Not collected: nothing is kept beyond serving the request, and a state name is coarser than Coarse Location's 3 km². The state the phone is in is already covered by the location types declared above in any case. **No change to the answers.** |
| The app's language (English or Spanish), sent with route, search and places requests (routes always; search and places only in Spanish)                                                                                                                                                        | App → relay → Geoapify, with the request it belongs to                                                                                        | Same as above                                                                                                                                                                                                                                                           | **No separate answer.** It is the app's own setting, not a data type Apple lists, and says nothing else about the user (not the phone's language list or region). It travels only inside requests already declared as Location and Search History.        |
| IP address and map area of loaded tiles                                                                                                                                                                                                                                                        | App → OpenFreeMap tile servers directly                                                                                                       | OpenFreeMap's privacy policy says access logs hold "No IP addresses and no URLs". Error logs may hold them briefly, and logs are deleted after 7 days.                                                                                                                  | No: we do not receive or retain it, and OpenFreeMap is not code in our app. It is disclosed in the privacy policy anyway.                                                                                                                                 |
| IP address when downloading the camera dataset (at app start)                                                                                                                                                                                                                                  | App → GitHub Pages                                                                                                                            | One nationwide file, so the request reveals nothing about where the user is                                                                                                                                                                                             | No: not retained by us; reveals no user data.                                                                                                                                                                                                             |
| Favorites, recent searches, settings                                                                                                                                                                                                                                                           | Stay on the phone (AsyncStorage). Settings can clear them.                                                                                    | On the phone only                                                                                                                                                                                                                                                       | No: never transmitted.                                                                                                                                                                                                                                    |
| A camera report the user chooses to send (note text and the spot's coordinates)                                                                                                                                                                                                                | App → OpenStreetMap (`api.openstreetmap.org`) directly, only on the user's explicit tap after an explainer. Public and anonymous.             | We never receive it and keep no copy. OpenStreetMap publishes it.                                                                                                                                                                                                       | **No change to the answers.** We (and our partners) never access it, so by Apple's definition we do not "collect" it, and Precise Location is already declared. Re-check before each submission.                                                          |
| Parking spot (one spot, time, optional note)                                                                                                                                                                                                                                                   | Stays on the phone (AsyncStorage); clears after 7 days                                                                                        | On the phone only                                                                                                                                                                                                                                                       | No: never transmitted.                                                                                                                                                                                                                                    |
| Lock Screen and Apple Watch camera alerts (opt-in): camera type and distance                                                                                                                                                                                                                   | Local notifications made on the phone; iOS mirrors them to a paired Apple Watch. No push service, token or server.                            | On the phone (and the user's own watch) only; removed once the camera is passed, at the end of the trip and at the next launch                                                                                                                                          | No: never transmitted to us or anyone else.                                                                                                                                                                                                               |
| Crash reports, analytics, identifiers                                                                                                                                                                                                                                                          | None. No crash SDK, no analytics, no advertising identifier                                                                                   | n/a                                                                                                                                                                                                                                                                     | No.                                                                                                                                                                                                                                                       |

So the questionnaire is answered **Yes** for "Location → Precise Location" and "Search History"
(App Functionality, not linked, not tracking) and **No** for everything else ("Contact info",
"Identifiers", "Usage data", "Diagnostics" and the rest). The app is not used for tracking, so the
App Tracking Transparency prompt is not needed.

## Permissions and background use (for the questionnaire's context)

Declared in `app.config.ts` and checked with `expo prebuild`: iOS location "When In Use" only and
background modes exactly `location` and `audio`; no microphone, motion or "Always"; local
notifications only, asked for when the user turns on "Alert on Apple Watch and Lock Screen" (no
push entitlement). Android:
fine and coarse location, a location foreground service, and notifications (so the trip
notification shows). Background location happens only during a trip, one the user starts or Drive
mode starting on its own while the app is open and the phone moves at driving speed (Settings →
Automatic driving alerts). Most of it is used only on the phone, but during a trip, also with the
screen off, two requests can carry it: a new route after leaving the planned one starts from the
current position, and the speed-limit trace sends the last few positions (both in the table above).
Both are Precise Location, already declared, so no answer on this page changes. See
`docs/privacy-data-flows.md` and `docs/background-location.md`.

## What to declare

| Data type                       | Purpose           | Linked to the user? | Used for tracking? | Why                                                                                                                                                                                                                                           |
| ------------------------------- | ----------------- | ------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Location → **Precise Location** | App Functionality | **No**              | No                 | Route endpoints are exact coordinates, and so are the short speed-limit traces sent in Drive mode and off route (2026-12-21). Nearby-places and business-name search also send the location rounded to about 1 km, which this already covers. |
| Search History                  | App Functionality | **No**              | No                 | Typed search text.                                                                                                                                                                                                                            |

"Not linked" is accurate because no identifier, account, IP address or device ID travels with
the request: the relay builds a fresh request with only the `accept` header and our API key, and
Geoapify sees a Cloudflare address, not the user's. The label reads "Data Not Linked to You:
Location, Search History", which is honest and still short.

## Conditions to re-check before each submission

1. **The relay stays log-free.** `workers/relay/wrangler.toml` keeps `observability.enabled =
false` and `logpush = false`, the source has no `console.log`, and the relay forwards no
   client headers. If any of that changes, redo this page. The relay's shared search cache
   (added 2026-12-21: search text and an area rounded to about 1 km, for up to an hour, with no
   IP, hash, token or device detail) changes no answer here: Search History and the rounded
   location are already declared, not linked and not used for tracking. If the cache ever kept
   anything that identifies the searcher, "not linked" would have to be re-checked.
2. **The provider's retention.** [Geoapify's privacy policy](https://www.geoapify.com/privacy-policy/)
   (read 2026-12-18) says it stores each request's body, headers, IP address and timestamp for
   access control and usage counting, that data for successful requests is "generally" held for no
   longer than 24 hours, and that IP addresses may be logged when a request fails. If Geoapify
   confirms in writing that request content is not kept beyond serving the request, "Data Not
   Collected" would become defensible again; until then, keep the answer above.

3. **The backup providers (added 2026-12-21).** When Geoapify is busy (out of credits, an error
   or a timeout), the relay sends the same route to openrouteservice (HeiGIT gGmbH, Germany) and
   the same search to LocationIQ (Unwired Labs; its US region, autocomplete from its nearest data centre), rebuilt the same way: no IP address,
   device detail or token, only our key. Same data types (Precise Location, Search History), same
   purpose (App Functionality), still not linked and not used for tracking, so **no answer
   changes**. Their retention is not "real time" or not stated: [LocationIQ's privacy
   policy](https://locationiq.com/privacy) (updated May 2020) says it records usage statistics,
   timestamps and the calling IP address (Cloudflare's) and gives no retention period; HeiGIT's
   policy could not be read when this was added (`TODO(owner)`). Both fit the conservative reading
   above. If a backup ever received anything that identifies the user, redo this page.

4. **Business search (added 2026-12-21).** Business names are looked up in our own copy of
   Overture Maps Places, hosted with the relay, so that lookup reaches no third party.
   When it finds no business, the app looks the text up as a place name through Geoapify or
   LocationIQ (`/v1/placename`, above). Same data types (Search History, Precise Location), same
   purpose (App Functionality), not linked and not used for tracking, so **no answer changes**.

5. **Third-party protection (guideline 5.1.1(i)).** The privacy policy must confirm that any
   third party we share user data with gives the same or equal protection. That is **not yet
   published**, because it has not been verified: HeiGIT's retention is unconfirmed
   and LocationIQ states none. After reading each provider's terms and policy, add this to "How we
   share information" in `site/privacy.html` and `site/es/privacidad.html` (`TODO(owner)`):

   > We share request data with these providers only to run the feature you asked for. We require,
   > through their terms, or have confirmed that each protects it at least as well as this policy
   > and Apple's App Store rules require.

Update `site/privacy.html` if the answer changes.
