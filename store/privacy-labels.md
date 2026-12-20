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

| Data                                                                                                                                    | Where it goes                                                                                                                       | Kept?                                                                                                                                                                                                                                                                   | Collected under Apple's definition?                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live location (GPS fixes)                                                                                                               | Nowhere. Alerts, off-route checks and navigation progress run on the phone. Background updates during a trip stay on the phone too. | On the phone only, in memory during a drive                                                                                                                                                                                                                             | No: "processed only on device".                                                                                                                                                                                                                    |
| Route start, stops and destination (precise coordinates)                                                                                | App → our Cloudflare Worker relay → Geoapify (routing)                                                                              | The relay keeps nothing: no logs, no storage, Workers observability off; the client IP and headers are stripped before the upstream call. Geoapify keeps request data for successful requests generally no longer than 24 hours, for access control and usage counting. | **Yes, conservatively**: a vendor generally holds it for up to 24 hours. Not linked: no identifier, account or user IP travels with it.                                                                                                            |
| Search text and map-center bias (bias rounded to 2 decimals, about 1 km)                                                                | App → relay → Geoapify (geocoding)                                                                                                  | Same as above                                                                                                                                                                                                                                                           | **Yes, conservatively**, for the same reason. Not linked.                                                                                                                                                                                          |
| The app's language (English or Spanish), sent with route, search and places requests (routes always; search and places only in Spanish) | App → relay → Geoapify, with the request it belongs to                                                                              | Same as above                                                                                                                                                                                                                                                           | **No separate answer.** It is the app's own setting, not a data type Apple lists, and says nothing else about the user (not the phone's language list or region). It travels only inside requests already declared as Location and Search History. |
| IP address and map area of loaded tiles                                                                                                 | App → OpenFreeMap tile servers directly                                                                                             | OpenFreeMap's privacy policy says access logs hold "No IP addresses and no URLs". Error logs may hold them briefly, and logs are deleted after 7 days.                                                                                                                  | No: we do not receive or retain it, and OpenFreeMap is not code in our app. It is disclosed in the privacy policy anyway.                                                                                                                          |
| IP address when downloading the camera dataset (at app start)                                                                           | App → GitHub Pages                                                                                                                  | One nationwide file, so the request reveals nothing about where the user is                                                                                                                                                                                             | No: not retained by us; reveals no user data.                                                                                                                                                                                                      |
| Favorites, recent searches, settings                                                                                                    | Stay on the phone (AsyncStorage). Settings can clear them.                                                                          | On the phone only                                                                                                                                                                                                                                                       | No: never transmitted.                                                                                                                                                                                                                             |
| A camera report the user chooses to send (note text and the spot's coordinates)                                                         | App → OpenStreetMap (`api.openstreetmap.org`) directly, only on the user's explicit tap after an explainer. Public and anonymous.   | We never receive it and keep no copy. OpenStreetMap publishes it.                                                                                                                                                                                                       | **No change to the answers.** We (and our partners) never access it, so by Apple's definition we do not "collect" it, and Precise Location is already declared. Re-check before each submission.                                                   |
| Parking spot (one spot, time, optional note)                                                                                            | Stays on the phone (AsyncStorage); clears after 7 days                                                                              | On the phone only                                                                                                                                                                                                                                                       | No: never transmitted.                                                                                                                                                                                                                             |
| Lock Screen and Apple Watch camera alerts (opt-in): camera type and distance                                                            | Local notifications made on the phone; iOS mirrors them to a paired Apple Watch. No push service, token or server.                  | On the phone (and the user's own watch) only; removed once the camera is passed, at the end of the trip and at the next launch                                                                                                                                          | No: never transmitted to us or anyone else.                                                                                                                                                                                                        |
| Crash reports, analytics, identifiers                                                                                                   | None. No crash SDK, no analytics, no advertising identifier                                                                         | n/a                                                                                                                                                                                                                                                                     | No.                                                                                                                                                                                                                                                |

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
notification shows). Background location happens only during a trip the user starts and never
leaves the phone, so it does not change any answer on this page. See
`docs/privacy-data-flows.md` and `docs/background-location.md`.

## What to declare

| Data type                       | Purpose           | Linked to the user? | Used for tracking? | Why                                                                                                                                   |
| ------------------------------- | ----------------- | ------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Location → **Precise Location** | App Functionality | **No**              | No                 | Route endpoints are exact coordinates. Nearby-places search also sends the location rounded to about 1 km, which this already covers. |
| Search History                  | App Functionality | **No**              | No                 | Typed search text.                                                                                                                    |

"Not linked" is accurate because no identifier, account, IP address or device ID travels with
the request: the relay builds a fresh request with only the `accept` header and our API key, and
Geoapify sees a Cloudflare address, not the user's. The label reads "Data Not Linked to You:
Location, Search History", which is honest and still short.

## Conditions to re-check before each submission

1. **The relay stays log-free.** `workers/relay/wrangler.toml` keeps `observability.enabled =
false` and `logpush = false`, the source has no `console.log`, and the relay forwards no
   client headers. If any of that changes, redo this page.
2. **The provider's retention.** [Geoapify's privacy policy](https://www.geoapify.com/privacy-policy/)
   (read 2026-12-18) says it stores each request's body, headers, IP address and timestamp for
   access control and usage counting, that data for successful requests is "generally" held for no
   longer than 24 hours, and that IP addresses may be logged when a request fails. If Geoapify
   confirms in writing that request content is not kept beyond serving the request, "Data Not
   Collected" would become defensible again; until then, keep the answer above.

Update `site/privacy.html` if the answer changes.
