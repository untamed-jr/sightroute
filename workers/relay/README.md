# Sightroute relay

A Cloudflare Worker between the Sightroute app and the routing and search provider. It holds the provider's API key and passes on only what a route or a search needs. It logs nothing and stores nothing about who asked. The one thing it keeps is a [short-lived shared cache](#shared-search-cache) of search answers.

The app always speaks the Valhalla (routing) and Pelias (geocoding) API shapes. The relay talks to the provider chosen by `PROVIDER`:

- **`geoapify`** (the default): [Geoapify](https://www.geoapify.com/)'s [Routing](https://apidocs.geoapify.com/docs/routing/) and [Geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/) APIs. The relay translates each request into Geoapify's form and each answer back into the Valhalla and Pelias shapes the app reads (`src/geoapify.ts`). Geoapify's free plan allows commercial use and a server-side relay, and gives 3,000 credits a day.
- **`valhalla`**: any Valhalla and Pelias server, such as a self-hosted one. Requests and answers pass through unchanged.

In `geoapify` mode, when Geoapify is out of credits or down, the relay answers from free backups instead: [LocationIQ](https://locationiq.com) for search and [openrouteservice](https://openrouteservice.org/) for routes. See [Overflow switch-over](#overflow-switch-over).

## Endpoints

Every endpoint except `/v1/health` needs the header `X-Sightroute-Client: <APP_TOKEN>`.

| Method and path                        | Upstream (`geoapify`)                         | Upstream (`valhalla`)                                   | Notes                                                                                                                                                                                                                     |
| -------------------------------------- | --------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/health`                       | none                                          | none                                                    | `{"ok":true}`. No token, no rate limit.                                                                                                                                                                                   |
| `POST /v1/route`                       | `GET {UPSTREAM_BASE}/v1/routing`              | `POST {ROUTE_URL}` (default `{UPSTREAM_BASE}/route/v1`) | Valhalla JSON body, at most 32 KB, 2 to 5 `locations` (start, up to 3 stops, destination), at most 50 `exclude_locations`, every point in the US, at most 5,000 km in straight lines between neighbouring locations.      |
| `GET /v1/autocomplete?text=&lat=&lon=` | `GET {UPSTREAM_BASE}/v1/geocode/autocomplete` | `GET {GEOCODING_URL}/autocomplete`                      | `text` is 1 to 200 characters. `lat`/`lon` are optional and go together, and are rounded to 2 decimals (about 1 km).                                                                                                      |
| `GET /v1/search?text=&lat=&lon=`       | `GET {UPSTREAM_BASE}/v1/geocode/search`       | `GET {GEOCODING_URL}/search`                            | Same as autocomplete.                                                                                                                                                                                                     |
| `GET /v1/reverse?lat=&lon=`            | `GET {UPSTREAM_BASE}/v1/geocode/reverse`      | `GET {GEOCODING_URL}/reverse`                           | The tapped point, capped at 4 decimals (about 11 m).                                                                                                                                                                      |
| `GET /v1/places?category=&lat=&lon=`   | `GET {UPSTREAM_BASE}/v2/places`               | none: answers 502 `upstream_unavailable`                | Category search. `category` is `gas`, `food`, `coffee`, `ev_charging`, `parking` or `groceries`. `lat`/`lon` are required and rounded to 2 decimals.                                                                      |
| `GET /v1/placename?text=&lat=&lon=`    | `GET {UPSTREAM_BASE}/v2/places`               | none: answers 502 `upstream_unavailable`                | Places by name (business name search). `text` as for search; `lat`/`lon` are required and rounded to 2 decimals.                                                                                                          |
| `GET /v1/business?text=&lat=&lon=`     | none: Sightroute's own Overture index in R2   | same                                                    | Businesses by name. `text` and `lat`/`lon` as for `/v1/placename`. `fallback=1` lets the relay ask TomTom when the index finds too little. 404 without the `PLACES` binding. See [Business search](#business-search).     |
| `POST /v1/speedlimit`                  | `POST {UPSTREAM_BASE}/v1/mapmatching`         | none: answers 502 `upstream_unavailable`                | The posted limit on the road the driver is on, from 2 to 8 recent fixes. JSON body at most 2 KB. With diagnostics only, a 502 adds a short `detail`: Geoapify's status and message, without the key, URLs or coordinates. |
| `GET /v1/packs/manifest.json`          | R2 bucket `PACKS`                             | R2 bucket `PACKS`                                       | Speed-limit pack manifest (see [Speed-limit packs](#speed-limit-packs)). 404 without the binding.                                                                                                                         |
| `GET /v1/packs/{state}.srsl`           | R2 bucket `PACKS`                             | R2 bucket `PACKS`                                       | One state's pack, gzip on the wire when accepted. `{state}` must be one of the 50 states or DC (Geofabrik slug). 404 without the binding.                                                                                 |

Successful responses are a Valhalla route (`{trip, id}`) or a Pelias-like GeoJSON `FeatureCollection`. In `valhalla` mode they are the upstream JSON, unchanged.

### How the Geoapify translation works

**Routes.** The sanitized Valhalla body becomes one Geoapify GET:

| Valhalla (from the app)                     | Geoapify                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `locations[].lat/lon`                       | `waypoints=lat,lon\|lat,lon`, at 6 decimals                                                       |
| intermediate `type: "via"` or `"through"`   | `intermediate_waypoint_mode=pass_through` (otherwise Geoapify's default, `stopover`)              |
| intermediate `type: "break"` (a stop)       | sent as is: Geoapify's default `stopover` ends a leg at each stop                                 |
| `costing: "auto"`                           | `mode=drive`                                                                                      |
| `directions_options.units`                  | `units=imperial` (miles) or `metric` (kilometers)                                                 |
| `directions_options.language` (`en-US`)     | `lang`: the exact tag if Geoapify has it, else its language (`en`), else `en`                     |
| `costing_options.auto.use_tolls: 0`         | `tolls` at the front of `avoid` (likewise `use_highways` to `highways`, `use_ferry` to `ferries`) |
| `exclude_locations`                         | `avoid=location:lat,lon\|location:lat,lon\|...`, at 5 decimals (about 1 m), deduplicated          |
| (always)                                    | `details=instruction_details`, `format=json`, `apiKey`                                            |
| `speed_limits: true` (Sightroute's own)     | adds `route_details` to `details` (1 more credit per waypoint pair); never sent to Valhalla       |
| `alternates`, `heading`, other point fields | not sent: Geoapify has no equivalent                                                              |

Geoapify's JSON result becomes a Valhalla `trip`: one leg per Geoapify leg, one maneuver per step (`from_index`/`to_index` become the shape indexes, `instruction.text`, `streets`, `pre_transition_instruction` and `post_transition_instruction` become the instruction, street names and spoken text), a precision-6 encoded `shape` per leg, and a `summary`. Lengths are in miles when Geoapify answers in miles (`units: "miles"`) and in kilometers otherwise. Geoapify's maneuver names (`StartAt`, `Right`, `SlightLeft`, `DestinationReached`, ...) map to Valhalla's numbers; an unknown name becomes a start on a leg's first step, an arrival on its last and "none" in between.

**Speed limits.** With `speed_limits: true` the relay asks for `route_details`. Geoapify then returns one step per road segment, and segments that need no turn have no `instruction`: those are folded into the maneuver before them, so the maneuvers are the same as without it. Each leg gets `speed_limits: [{begin_shape_index, end_shape_index, speed_limit, unit}]`, merging neighbouring segments with the same limit. A segment with a missing, zero or implausible limit leaves a gap, which the app shows as "unknown" (no sign). Geoapify does not document the unit of `speed_limit`, but it is always km/h: on I-5 (posted 70 mph) it returns 113 whatever `units` asks for. When the answer is in miles the relay converts to mph and rounds to the nearest 5, which gives back the posted sign (113 km/h → 70 mph). The smoke test checks this on I-5 every run. `route_details` adds 1 credit per waypoint pair: a plain route goes from 1 to 2 credits, an avoidance round from 2 to 3.

**One route per request.** Geoapify has no alternates, so every response has one route. The app's planner already asks again with the cameras on that route added to `exclude_locations` when it plans a Privacy route, so the relay makes exactly one upstream call per app request. Geoapify's routing docs ("How Routing credits are calculated") price each request at 1 credit per waypoint pair, **plus 1 for each avoid toggle** (`tolls`, `highways`, `ferries`), plus 1 for the batch of `location:` avoids, plus 1 for `route_details` when the app asks for speed limits, plus 1 per completed 500 km. With `t` Route options on (0 to 3), and speed limits off:

- a normal route costs `1 + t` credits (1 to 4);
- a Privacy route costs `1 + t` for the first request plus `2 + t` for each avoidance round, up to 6 rounds: at most `13 + 7t`, so 13 with no Route options and 34 with all three (plus a retried round, if any). This assumes Geoapify counts all the `location:` points of one request as one "batch", which its pricing page says but doesn't define; if it charged per point, a Privacy route could cost far more. Check the usage counter on myprojects.geoapify.com before and after one smoke-test run to confirm;
- a reroute costs the same as the route it replaces.

**Stops.** A trip with stops (up to 3, Route preview → Add stop) is one request with more waypoints: the start, the stops in order, then the destination, each stop a `type: "break"` location that Geoapify turns into the end of a leg (its default `intermediate_waypoint_mode`, `stopover`). Geoapify's OpenAPI spec (Routing API 1.2.2) allows up to 1,000 waypoints; the relay accepts at most 5 locations, so at most 3 stops, and refuses more with `400 invalid_request` before calling Geoapify. Apps up to 0.3.0 always send exactly 2 locations, and their requests produce the same Geoapify URL as before (a test checks it byte for byte). Each stop adds a waypoint pair, so with `s` stops every request costs `s` more credits, and `route_details` (speed limits) `s` more again, since both are counted per waypoint pair. A Privacy route plans the whole trip at once (every avoidance round carries the stops), so with `s` stops it costs up to `7s` more than the same trip without stops (`14s` with speed limits), on top of the figures above: with 3 stops, no Route options and speed limits on, a Privacy route is up to `20 + 42 = 62` credits. **Stop edits plan the fastest route only.** Each stop added, removed or moved on the route preview plans the trip again, and a full Privacy plan for every edit adds up: with speed limits on, the first Privacy plan and then one for each of 3 stops added would cost up to 20 + 34 + 48 + 62 = 164 credits of the 3,000 a day. So once the stops have been edited, the app (`src/app/route.tsx`) plans only the fastest route through them (1 request: `1 + s` credits, `2 + 2s` with speed limits) and runs the Privacy rounds once, for the stops as they then are, when the driver asks: Compare with Privacy route, turning the Privacy route switch on, or Go with the switch on (Go waits for the Privacy route, then starts it). The same trip then costs up to 20 for the first plan, 4 + 6 + 8 for the fastest plans after each stop, and up to 62 for the one Privacy plan at the end: 100 at most, and 38 if the driver keeps the fastest route. A trip without stops is planned as before: with the switch on, the Privacy route straight away. While a trip is being driven the hidden route preview plans nothing, so reaching a stop costs nothing. A reroute sends only the stops still ahead.

The speed-limit sign (on by default) adds 1 to every one of those requests: `2 + t` for a normal route and up to `20 + 7t` for a Privacy route.

**Route options.** The app sends Valhalla's `costing_options.auto.use_tolls`, `use_highways` and `use_ferry`, set to 0, for each option the user turned on. The sanitizer rebuilds `costing_options` from exactly those three keys (numbers from 0 to 1) and drops everything else in it. For Geoapify each one set to 0 becomes the rule `tolls`, `highways` or `ferries` (full importance) at the front of the one `avoid` parameter, before the `location:` rules, joined with `|` as Geoapify's own example does (`avoid=tolls:1|ferries|location:35.234045,-80.836392`). The URL cap below only ever cuts `location:` rules. Like location avoids, these are strong preferences: a route still uses a toll road or ferry when there is no other way. In `valhalla` mode the options pass through unchanged.

**Avoid points.** Geoapify's docs describe `avoid=location:lat,lon` and say "each polygon or batch of avoid locations adds 1 credit". They give no URL-length limit and no maximum number of avoid locations, so the relay keeps the routing URL under 7,000 characters: if the list is too long, the points the app sent first (its own exclusions, then the cameras on the best route so far) are kept and the rest dropped. The app's limit of 50 points takes about 2,000 characters, so nothing is dropped today. Geoapify treats avoids as strong preferences, not hard exclusions: if there is no other road, the route still uses it. The OpenAPI spec lists a `polygon` avoid type, but its syntax is not documented, so the relay doesn't use it.

**No route.** Geoapify's [unreachable waypoints how-to](https://apidocs.geoapify.com/how-to/routing/handle-unreachable-waypoints/) gives 400 messages such as "No path could be found for input". A 400 whose message says no route, path or suitable road was found, or a 200 with no results, becomes `upstream_rejected` with Valhalla's no-route code 442. Other 400s become `upstream_rejected` without a code. With diagnostics only (see [Diagnostics](#diagnostics)), a `/v1/route` rejection of Geoapify's 400 adds a short `detail`: its status and message, without the key, URLs, key-like strings or decimal numbers.

**Places (category search).** One Geoapify [Places API](https://apidocs.geoapify.com/docs/places/) v2 GET: `categories` from a fixed table (`gas`: `service.vehicle.fuel`; `food`: `catering.restaurant,catering.fast_food`; `coffee`: `catering.cafe`; `ev_charging`: `service.vehicle.charging_station`; `parking`: `parking.cars`; `groceries`: `commercial.supermarket`; all in the Places OpenAPI spec's category list), `filter=circle:lon,lat,10000`, `bias=proximity:lon,lat` (nearest first), `limit=20` and `lang=en`, around the point rounded to 2 decimals. **Cost: 1 credit per call** (Geoapify charges 1 credit per 20 places returned). The Places docs mark a `countrycode` filter "coming soon", so the relay does not send one; it keeps only results whose `country_code` is `us`. Each result becomes the same Pelias-like feature as search (`name`, `label`, `gid`), with `category` set to the app's category; Geoapify's distance from the rounded point, raw OSM tags and contact details are dropped. The app works out distances itself from the phone's precise position. Pelias has no category search the passthrough could use, so in `valhalla` mode the route answers 502 without calling out.

**Places by name.** Geocoding often misses small businesses that are in OpenStreetMap as places but not as addresses, so when a search finds no business at all the app asks `/v1/placename` once (on the search key, or after typing pauses for a second, never per keystroke). One Geoapify Places v2 GET: `name` (the search text), `categories` set to the top-level categories people look businesses up in (`accommodation`, `activity`, `amenity`, `catering`, `childcare`, `commercial`, `education`, `entertainment`, `healthcare`, `leisure`, `office`, `pet`, `production`, `religion`, `rental`, `service`, `sport`, `tourism`; the Places API needs `categories` even with `name`), `filter=circle:lon,lat,50000`, `bias=proximity:lon,lat`, `limit=20` and `lang`, around the point rounded to 2 decimals as for search. Only US results are kept, as for category search, and each gets its most specific Geoapify category (`catering.cafe`). **Cost: 1 credit per call.** Geoapify doesn't document whether `name` matches whole names, words or prefixes, or ignores case; the smoke test prints what a partial name finds. Requests from 0.2.1 and 0.3.0 are untouched: a test pins the exact Geoapify URL of every request they make, and search never adds a name search of its own.

The geocoding request itself doesn't hold businesses back: it sends no `type` filter (which would restrict results to one kind) and asks for 10 results, more than Geoapify's default of 5.

**Speed limit off a route.** In Drive mode, and while off route or rerouting, the app has no route to read limits from, so it sends a short trace of recent fixes: `{ "points": [{ "lat", "lon", "bearing"?, "t"? }] }`, 2 to 8 points, oldest first, `t` in seconds since the first point. The relay checks every point is in the US (coarse boxes for the contiguous US, Alaska, Hawaii and Puerto Rico with the Virgin Islands), no more than 1 km from the one before, bearings 0 to 360 and times in order within 300 s, rounds points to 5 decimals and bearings to whole degrees, and drops every other key. It POSTs Geoapify's [Map Matching API](https://apidocs.geoapify.com/docs/map-matching/) `{mode: "drive", waypoints: [{location: [lon, lat], timestamp?, bearing?}]}`. Timestamps are counted from 2000-01-01T00:00:00Z, not the real clock, so Geoapify gets the gaps between fixes but not the time of day. It sends no `geocode_step_address` (1 credit per step). **Cost: 1 credit per call** (1 per 100 waypoints, and a trace has at most 8).

The answer is for the step the last point matched (its `leg_index` and `step_index`), and only when that point is `matched`, `interpolated` or `merged` (not `unmatched`) within 35 m: `{"speed_limit": 35, "unit": "mph", "road_class": "residential", "shape": "<polyline6>"}`. `speed_limit` is Geoapify's value read as km/h and turned into the posted mph sign with the same `kmhToPostedMph` as route limits (the docs don't give the unit; the routing API's is km/h), or `null` when the step has none or an implausible one. `shape` is the step's matched stretch, so the app can keep the limit while the driver stays on that road. When the last point matched no road: `{"speed_limit": null, "unit": "mph"}`, never a guess. Street names, speeds, OSM ids and the matched points are dropped. The matched geometry follows the trace, so it may end at the last point rather than run on ahead; the app's hold rule allows for that (see `apps/mobile/src/nav/liveSpeedLimit.ts`). The smoke test checks the unit on I-5 and prints how far the stretch runs past the last point.

**Search.** `text`, `bias=proximity:lon,lat` (the rounded bias), `filter=countrycode:us`, `lang=en`, `limit=10` and `format=geojson`. **Reverse:** `lat`, `lon`, `countrycodes=us`, `lang=en`, `limit=1`, `format=geojson`. Each result becomes a Point feature with `name` (Geoapify's `address_line1`), `label` (`formatted`, without the trailing country), `gid` (`place_id`), `layer` (from `result_type`) and `category`. Everything else in Geoapify's answer is dropped.

### Languages

The app speaks English and Spanish. Everything stays backward compatible: a request that does not ask for Spanish produces exactly the upstream URL it always did (`lang=en`).

- **Routes.** The app sends `language` (top level and in `directions_options`) as `en-US`, or `es-US` when the driver uses Spanish. The relay maps the tag as in the table above, so `es-US` becomes `lang=es` and every other value stays as before. The turn instructions, spoken lines and street-name wording then come back from Geoapify in Spanish. Released apps (0.2.1 sends none, 0.3.0 sends `en-US`) still get `lang=en`.
- **Search, reverse and Places.** An optional `lang=es` query parameter on `/v1/autocomplete`, `/v1/search`, `/v1/reverse` and `/v1/places` swaps `lang=en` for `lang=es` in the Geoapify call. Any other value, or none, is ignored: nothing but `es` is forwarded, so the upstream URL for an English or older app is unchanged. In `valhalla` (Pelias) mode `lang=es` is passed on to Pelias only when asked for.

Spanish search results and instructions need this version of the relay to be deployed; until then a Spanish app gets English results from the older relay (the extra parameter is ignored there).

## Errors

Errors are JSON `{"error": "<code>"}`:

| Status | `error`                                                                                                                                               | Meaning                                                                                                                                                                                                                                                                                                                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_json`, `invalid_request`, `invalid_coordinates`, `missing_text`, `text_too_long`, `too_many_exclusions`, `invalid_category`, `trip_too_long` | The request was refused before reaching the upstream. A speed-limit point outside the US, or more than 1 km from the one before, is `invalid_coordinates`.                                                                                                                                                                                                                                     |
| 400    | `upstream_rejected` (plus `code`, a Valhalla error code, when known; `/v1/route` may add `detail` with diagnostics)                                   | The upstream refused the input. For routes this usually means no route was found (`code` 442, or 171 for no road near a point). The app treats a rejection without a code as no route.                                                                                                                                                                                                         |
| 401    | `unauthorized`                                                                                                                                        | Missing or wrong `X-Sightroute-Client`.                                                                                                                                                                                                                                                                                                                                                        |
| 404    | `not_found`                                                                                                                                           | Unknown path.                                                                                                                                                                                                                                                                                                                                                                                  |
| 405    | `method_not_allowed`                                                                                                                                  | Wrong method. The `Allow` header names the right one.                                                                                                                                                                                                                                                                                                                                          |
| 413    | `body_too_large`                                                                                                                                      | Route body over 32 KB, or speed-limit body over 2 KB.                                                                                                                                                                                                                                                                                                                                          |
| 429    | `rate_limited`                                                                                                                                        | Over 180 requests per minute, or over 60 a minute of routes, speed limits or TomTom fallbacks (each counted on its own). `Retry-After: 60`.                                                                                                                                                                                                                                                    |
| 502    | `upstream_unavailable`                                                                                                                                | Network error, timeout (10 s), redirect, upstream 404 or 5xx, the upstream refused our key or quota (401, 403, 429), an answer the relay can't translate, or an unknown `PROVIDER`. With backups: Geoapify and the backup both failed, the backup's own limit was reached, the endpoint has no backup, or a Privacy route is past openrouteservice's limits. The app shows its "busy" message. |
| 503    | `rate_limiter_unavailable`                                                                                                                            | The rate limiter failed, so the relay fails closed.                                                                                                                                                                                                                                                                                                                                            |

Every response carries `cache-control: no-store` and no CORS headers. The relay serves the native app only, so browsers get no cross-origin access.

## Privacy

What reaches the upstream, and nothing more:

- **Routes, `geoapify`:** the waypoints at 6 decimals, the excluded points at 5 decimals, units and language, and the fixed parameters above. Nothing else from the body.
- **Routes, `valhalla`:** the waypoints (`lat`, `lon`, `type`, `heading`, `heading_tolerance`, `radius`, `preferred_side`), `exclude_locations` (same fields) and the routing options (`costing`, `exclude_polygons`, `alternates`, `units`, `language`, `directions_type`, `format`, `shape_format`). `directions_options` is rebuilt from its `units` (`miles` or `kilometers`) and `language` (a language tag such as `en-US`); `id` is kept only when it is a short label of letters, digits, `-` and `_`. Route points keep full precision, because they are the trip itself.
- **Both:** `costing_options` is rebuilt to just `auto.use_tolls`, `auto.use_highways` and `auto.use_ferry` (numbers from 0 to 1); for Geoapify they become the `tolls`, `highways` and `ferries` avoid rules. `date_time`, other keys, and waypoint labels such as `name` or `street` are dropped by the sanitizer before either provider sees them.
- **Places:** the category's fixed Geoapify place types, and the point rounded to 0.01° (about 1 km) as a 10 km circle and a proximity bias. Nothing else from the query.
- **Search:** `text`, the map-center bias rounded to 0.01°, and the US filter (`filter=countrycode:us`, or `boundary.country=US` for Pelias). Other query parameters are dropped.
- **Reverse:** the point, rounded to 0.0001°, and the US filter.
- **Places by name:** the search text, the fixed business categories, and the point rounded to 0.01° as a 50 km circle and a proximity bias.
- **Business search:** nothing, usually: `/v1/business` is answered from Sightroute's own copy of Overture Maps Places in R2. Only with `fallback=1`, a thin answer and `TOMTOM_API_KEY` set does TomTom get the search text and the point rounded to 0.01°, with `countrySet=US` and the language.
- **Speed limit:** 2 to 8 recent points of the drive, at 5 decimals (about 1 m), their whole-degree bearings, and the seconds between them counted from a fixed date (not the time of day). Sent only while the speed-limit sign is on and the driver is moving with no route to read limits from. Geoapify keeps request data for up to 24 hours under its privacy policy; the relay keeps nothing.
- **Always:** the relay's own key (`apiKey` for Geoapify, `api_key` for Valhalla/Pelias), and the headers `accept` (and `content-type` on Valhalla route POSTs). Nothing else.

What never reaches the upstream: the client's IP address (`cf-connecting-ip`, `x-forwarded-for`, `x-real-ip`, `true-client-ip`), `user-agent`, `accept-language`, cookies, referer, Cloudflare's `cf-*` headers and the app token. The upstream sees a Cloudflare IP.

> **To verify after the first deploy.** The tests check the request this code builds, not what Cloudflare's edge adds to a Worker's outbound request. Cloudflare's docs don't state what a non-Cloudflare upstream (such as Geoapify) receives as `cf-connecting-ip` when the Worker sets nothing. Before launch, set `PROVIDER = "valhalla"` and point `ROUTE_URL` at a header-echo endpoint once and confirm no client IP arrives. If one does, set the header to a fixed value in `src/upstream.ts` and update `docs/privacy-data-flows.md`.

What the relay keeps: nothing about who asked. The only thing it holds is the [shared search cache](#shared-search-cache): sanitized search requests and their answers, for up to an hour, with no IP, hash, token or header.

- Workers Logs, invocation logs, traces and Logpush are all off in `wrangler.toml`.
- There is no `console` call anywhere in `src/`.
- The rate limiter is keyed on a SHA-256 of the client IP (for IPv6, of its /64 network, since one client normally holds a whole /64). That is pseudonymous, not anonymous (an IPv4 hash can be reversed by enumeration), so what matters is that the key and its counter live only in memory at the Cloudflare location, for the 60-second window, and are never written anywhere.
- Upstream error bodies are never relayed, since they can echo the request URL and with it the API key. The Geoapify translation keeps only the fields listed above.

What this does **not** guarantee:

- Cloudflare terminates TLS and sees each request, as any host would. Its own edge and security logs are covered by Cloudflare's privacy policy, not by this code.
- Someone with access to the Cloudflare account could turn logging back on in the dashboard or run `wrangler tail`. The config in this repo is the source of truth, and every deploy re-applies it.
- The upstream sees the route points, excluded camera points and search text, though not who sent them. [Geoapify's privacy policy](https://www.geoapify.com/privacy-policy/) says it stores each request (including its parameters, headers and the caller's IP address, which for us is Cloudflare's) for access control and usage counting, and that data for successful requests is generally held for no longer than 24 hours. It may also log IP addresses when a request fails. A self-hosted server's logging is up to whoever runs it.
- `X-Sightroute-Client` ships inside the app, so it is a speed bump against casual abuse, not a secret. The rate limit is the real control.

## Shared search cache

Geoapify's free plan gives 3,000 credits a day for every user together, so the relay keeps answers to identical searches for a short time and answers them without asking Geoapify again (`src/cache.ts`).

- **What is cached:** successful answers to `/v1/autocomplete`, `/v1/search`, `/v1/places` and `/v1/placename` in `geoapify` mode, already translated to the Pelias-like shape the app reads (names, labels, positions, categories; none of Geoapify's raw fields).
- **What is not:** routes and speed limits (every one is different, and they hold precise points), reverse lookups (a point rounded to about 11 m is almost never shared, so caching one would keep a precise point for nothing), errors and upstream rejections, input errors, and **empty answers**. Empty answers are not cached so that a place added to OpenStreetMap, or one Geoapify failed to find for a moment, shows up at once; a name search that finds nothing (the common case for `/v1/placename`) therefore still costs a credit each time. Caching empty answers for a shorter time is an option for the owner if the daily credits run short.
- **For how long:** `max-age=3600` (1 hour). Places and addresses change far more slowly than that; an hour keeps the window in which search text sits at Cloudflare short.
- **The key** is a synthetic `GET` URL under the relay's own host, `https://<relay host>/__cache/v1/geoapify/<endpoint>?<params>`, built only from the sanitized request: the search text trimmed and lower-cased (Geoapify's search ignores case), or the category, the bias point already rounded to 0.01° (about 1 km), the US filter and `lang`, sorted by name. Nothing else is normalized. Geoapify's geocoding ignores case; its Places `name` filter doesn't document case handling, so a name search typed in other case may, in theory, share an answer it would not otherwise get (the smoke test prints what a lowercase partial name finds). The key never holds the API key (any `apiKey`/`api_key` parameter is dropped even if one slipped in), the app token, the client's IP or its hash, or any header; the tests check this against the stored key and entry. The `v1` segment changes when the stored shape does, so a deploy never serves answers translated by older code.
- **Order of checks:** the token and the rate limit are checked first, so a cached answer is never served without the token and every hit counts against the per-client limit. Then the cache, then Geoapify.
- **Fails open:** if the Cache API is missing or throws, the relay asks Geoapify as before.
- **Header:** with diagnostics only (see [Diagnostics](#diagnostics)), successful answers from these endpoints carry `X-Sightroute-Cache: hit` or `miss`, for the smoke test. Sent to everyone, it would let whoever holds the app token tell that someone searched the same text in the same 1 km area at the same Cloudflare data centre within the last hour, so the app never gets it. The answer to the client is still `cache-control: no-store`.
- **Where it works:** the Cache API is per Cloudflare data centre. Cloudflare's docs disagree about `*.workers.dev`: one page says Cache API operations there have no effect, while the Cache API page implies they work. The smoke test settles it for a deploy: if its repeated search reports `X-Sightroute-Cache: miss`, the cache is not taking effect on that host, nothing is saved there and nothing breaks, and the credit saving needs the relay on a custom domain or a route on a zone. If it reports `hit`, the cache works there and everything in this section applies.
- **Geoapify's terms:** checked 2026-12-21, they say nothing about caching results. Their one related rule forbids getting around usage metering by spreading requests across accounts or keys; a cache does not do that, it simply sends fewer requests from the one key.

## Business search

`GET /v1/business` finds businesses by name near a point, like a navigation app's search (`src/business.ts`). Design, costs and the monthly refresh are in [docs/business-search.md](../../docs/business-search.md).

- **Main source: Overture Maps Places**, self-hosted. `.github/workflows/places-index.yml` builds an index of the US places (confidence at least 0.4, closed places dropped) with `tools/places` and can upload it to the R2 bucket `sightroute-places`, one object per 0.5° cell under `v1/`. The relay reads only the few compressed blocks a query needs with ranged reads (`src/placesIndex.ts`), and keeps recently read blocks in isolate memory (at most 24 MB). No third party sees these searches.
- **Ranking:** name match (whole name, name starts with the text, first word, any word), then distance (within 40 km of the rounded point), then Overture's confidence. At most 10 results.
- **Fallback: TomTom Search API** (POI Search, `src/tomtom.ts`), only when the app sends `fallback=1` (it does once typing pauses or on submit, never per keystroke), the index found fewer than 3 good matches and no exact one, the text has a word of at least 3 letters, `TOMTOM_API_KEY` is set, and the client is within its costly limit (60 TomTom fallbacks a minute, counted only when TomTom would be asked). Otherwise the index answer comes back alone. In TomTom's URL path, `/`, `\`, `?`, `#`, `%`, `.` and control characters in the text become spaces. TomTom places are merged in, ranked the same way, and dropped when the index already has the same name within 150 m.
- **TomTom limits, per isolate:** 2,000 a UTC day (free tier: 2,500), 5 a second; after a 403, none until midnight UTC; after a 429, a 5xx or a timeout, none for 60 s. The index answer is returned either way.
- **Never cached:** neither answer goes through the shared search cache, and TomTom answers are never stored or added to the index. TomTom's terms are not verified (docs.tomtom.com could not be read); see the doc above.
- **`source`:** every feature carries `source` (`overture` or `tomtom`), plus `address`, `category`, and `phone` and `website` when known, so the app can show the right credit.
- **Without the binding** the route does not exist: 404 `not_found` before the token check, exactly as before. 0.2.1 and 0.3.0 apps never call it.

## Overflow switch-over

Geoapify stays the main provider. When it fails, the relay answers the same request from a backup, if that backup's key is set (`src/failover.ts`):

| Endpoint                       | Backup                                                                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `/v1/route`                    | openrouteservice `POST https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson` (`ORS_API_KEY`)                   |
| `/v1/autocomplete`             | LocationIQ `GET https://api.locationiq.com/v1/autocomplete` (`LOCATIONIQ_API_KEY`)                                                  |
| `/v1/search`, `/v1/placename`  | LocationIQ `GET https://us1.locationiq.com/v1/search`                                                                               |
| `/v1/reverse`                  | LocationIQ `GET https://us1.locationiq.com/v1/reverse`                                                                              |
| `/v1/places`, `/v1/speedlimit` | none: 502, as before. LocationIQ's Nearby is a beta whose free-plan status isn't documented, and nothing free matches map matching. |

**When.** A Geoapify answer of 401, 402 or 403, a 429, any 5xx, a 404, a redirect, a network error, a timeout, or a 200 the relay can't translate. Never a 400 or 422: that is an answer (bad input or no route). Geoapify documents no "out of credits" response and calls its daily limit "soft", so which of these it sends when the 3,000 credits are spent can only be seen live.

**Remembering it.** After a quota answer (401, 402, 403, or a 429 whose body clearly speaks of a daily quota or credits, and not of a per-second rate, a burst or "too many requests") the relay stops asking Geoapify until the next midnight UTC and goes straight to the backup. After an error (a 5xx, 404, redirect, network failure or timeout) the endpoints with a backup skip Geoapify for a minute (`COOL_OFF_MS`). Any other 429 (Geoapify's 5-a-second limit) or an answer it can't translate fails over that one request and is not remembered; a speed-limit lookup that meets such a 429 is retried once after 400 ms. Category and place-name search let only a quota answer rest Geoapify (a Places name search can be slow, and its timeout says nothing about routing or map matching; such an error sends name search alone straight to LocationIQ for the minute), and speed limits never do: map matching can be refused or limited on its own while routing and search still work. Category search and speed limits have no backup: during a quota rest they answer 502 without calling Geoapify, but during the one-minute error cool-off they still ask it, since not asking would be a sure 502. The time is a module variable, so it lives per Worker isolate: each Cloudflare location, and each new isolate, finds out for itself with one request. No binding and no storage; only a timestamp, nothing about any request.

**Without keys nothing changes.** With neither backup key set the relay behaves exactly as before: Geoapify every time, its failure passed on, nothing remembered. With only one key set, only that half fails over. With Geoapify healthy, the upstream URLs are byte-identical to before (the tests check it), and the backups are never called.

**Time budget.** The app gives up after 15 s. A backup asked after Geoapify failed gets what is left of 13 s, at least 2 s; asked straight away (Geoapify resting), the normal 10 s.

**Search on LocationIQ.** The same sanitized parameters: `q` (the text), `countrycodes=us`, `accept-language` `en` or `es`, `limit=10`, and for a bias a preferred `viewbox` 50 km either side of the point already rounded to 0.01° (not bounded, like Geoapify's proximity bias). Search and reverse add `format=json`, `addressdetails=1` and `normalizecity=1`; autocomplete adds `dedupe=1`. A name search is a search with `bounded=1` to a box 50 km either side of the rounded point and `limit=20`. Reverse sends the point at 4 decimals. Answers keep US results only (`country_code`), and become the same Pelias features: `name` (the place's own name, else house number and street), a short `label` (name, street, city, state and ZIP), `gid` (`locationiq:<place_id>`) and `layer` (`venue` for shops, amenities, tourism and other businesses, so the app's business check works the same; `address`, `street`, `locality` and so on otherwise). A 404 ("Unable to geocode") is no results, a 400 is `upstream_rejected` as for Geoapify, and anything else is 502. The answers go into the shared search cache like Geoapify's: LocationIQ lets free accounts cache request-response pairs for up to 48 hours.

**Routes on openrouteservice.** The key goes in the `Authorization` header, never the URL. The body is `coordinates` (`[lon, lat]`, 6 decimals), `instructions: true`, `language` (the tag's primary subtag if openrouteservice has it, else `en`) and `units` (`mi` or `km`), plus `options`: `avoid_features` (`tollways`, `highways`, `ferries` for the Route options set to 0) and `avoid_polygons`. The GeoJSON answer becomes a Valhalla `trip`: openrouteservice gives one segment per waypoint pair and indexes steps into the whole line, so each leg (up to the next `break` stop) gets its stretch of the line as a precision-6 `shape` and its step indexes rebased onto it; a `via` stop's arrival is dropped and its departure becomes "continue". Instruction types map as Left 15, Right 10, Sharp left 14, Sharp right 11, Slight left 16, Slight right 9, Straight 8, Enter roundabout 26, Exit roundabout 27, U-turn 13, Goal 4, Depart 1, Keep left 24, Keep right 23. A 404 or 400 with code 2009 (route not found) or 2010 (point not found) is Valhalla's no-route (`upstream_rejected`, 442); any other error is 502, never no-route. Headings and alternates are not sent.

**Speed limits on openrouteservice: none.** Its `extra_info` values (steepness, suitability, surface, waycategory, waytype, tollways, traildifficulty, osmid, roadaccessrestrictions, countryinfo, green, noise, csv, shadow; API reference and `APIEnums.ExtraInfo`, Dec 2026) include no `maxspeed`, so a backup route carries no `speed_limits` and the app shows no sign for it.

**Privacy routes on openrouteservice.** Each excluded point (deduplicated at 5 decimals, as for Geoapify) becomes a 20 m square in one `MultiPolygon`. The app sends the point on its route's line beside each camera, so the square covers that road. The hosted API's limits (openrouteservice.org/restrictions, and `ApiService.validateAreaLimits` and `RoutingService` in its source):

- 200 km² and 20 km extent **per polygon**: a 20 m square is 400 m², far below. The source checks each polygon and sets no limit on how many; the relay sends at most 50, its own cap on `exclude_locations`.
- **150 km of route with avoid areas**, measured as the straight lines between consecutive waypoints (stops included). The relay measures the same way and refuses at 148.5 km (1% margin) before calling.
- Without avoid areas the limit is 6,000 km.

A Privacy route past a limit is refused with 502 and never sent without its avoids, so it can't quietly become a route that drives past the cameras. The app's planner treats that as a failed round and keeps the best route so far, marked as not fully searched.

**Backup rate limits.** LocationIQ's free plan allows 2 requests a second, 60 a minute and 5,000 a day; openrouteservice's Standard plan about 2,000 directions a day and 40 a minute. The relay counts per isolate, only requests it actually sends (a refused Privacy route costs nothing), and answers 502 without calling once a second or minute is full. That is a best effort: isolates at other Cloudflare locations count separately, so the backups' own 429s can still come back, also as 502. Daily quotas are not counted; past them the backup answers 429 and the app sees 502.

**Attribution.** LocationIQ's free plan requires a prominent link back, in the form `<a href='https://locationiq.com'>Search by LocationIQ.com</a>` (pricing page, Dec 2026). The app's About screen and the website's credits carry it, with a credit for openrouteservice by HeiGIT.

## Configuration

| Name                 | Kind    | Default                        | Purpose                                                                                                                                  |
| -------------------- | ------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `PROVIDER`           | var     | `geoapify`                     | `geoapify` (translate to Geoapify) or `valhalla` (pass through to Valhalla/Pelias). Anything else returns 502.                           |
| `UPSTREAM_BASE`      | var     | `https://api.geoapify.com`     | Base of the API.                                                                                                                         |
| `ROUTE_URL`          | var     | `{UPSTREAM_BASE}/route/v1`     | `valhalla` only: full Valhalla route URL, for a self-hosted Valhalla, e.g. `https://valhalla.example/route`.                             |
| `GEOCODING_URL`      | var     | `{UPSTREAM_BASE}/geocoding/v1` | `valhalla` only: Pelias prefix, for a self-hosted Pelias, e.g. `https://pelias.example/v1`.                                              |
| `UPSTREAM_API_KEY`   | secret  | none                           | Sent as `apiKey` (Geoapify) or `api_key` (Valhalla/Pelias). Leave unset for an upstream that needs no key.                               |
| `APP_TOKEN`          | secret  | none                           | Value the app sends in `X-Sightroute-Client`. If unset, every request gets 401.                                                          |
| `LOCATIONIQ_API_KEY` | secret  | none                           | `geoapify` mode only: LocationIQ access token for search failover. Unset: no search backup.                                              |
| `ORS_API_KEY`        | secret  | none                           | `geoapify` mode only: openrouteservice key for routing failover. Unset: no routing backup.                                               |
| `RL`                 | binding | 180 requests / 60 s            | Workers Rate Limiting binding.                                                                                                           |
| `RL_COSTLY`          | binding | 60 requests / 60 s             | Rate Limiting binding for routes, speed limits and TomTom fallbacks, each counted on its own. Missing: those answer 503.                 |
| `DIAG_TOKEN`         | secret  | none                           | Diagnostics for the smoke test (see [Diagnostics](#diagnostics)). Unset: no request gets them.                                           |
| `PACKS`              | binding | none                           | Optional R2 bucket with the speed-limit packs. Unset: `/v1/packs/...` answers 404 and the app uses live.                                 |
| `PLACES`             | binding | none                           | R2 bucket with the Overture business index. Unset: `/v1/business` answers 404. Commented out in `wrangler.toml` until the bucket exists. |
| `PLACES_PREFIX`      | var     | `v1/`                          | Where the index is in the bucket.                                                                                                        |
| `TOMTOM_API_KEY`     | secret  | none                           | TomTom Search API key for the business-search fallback. Unset: no fallback.                                                              |

Self-hosted Valhalla and Pelias usually run on separate hosts, so with `PROVIDER = "valhalla"` set `ROUTE_URL` and `GEOCODING_URL` rather than only `UPSTREAM_BASE`.

Geoapify's free plan allows up to 5 requests a second for the whole key, shared by every user. The relay's own limit is per client (180 a minute), so a busy minute can still hit Geoapify's limit; the app then shows "temporarily unavailable" and the user can retry.

The speed-limit trace counts against the same limit, at most 3 a minute from one phone (the app asks at most once every 20 s). The per-client limit is 180 rather than 60 because one Privacy route plan makes up to 7 route calls (plus a retry if a round fails), search asks once typing pauses for 300 ms (and answers from the edge cache and the phone's own memory cost nothing), and mobile carriers put many phones behind one IP address (CGNAT), which all share one key. The period stays 60 seconds, the longest the binding allows. On top of that, `RL_COSTLY` allows 60 a minute per client for each of routes, speed limits and TomTom fallbacks: these spend provider credits on every call, and 60 still covers several full Privacy plans a minute.

## Speed-limit packs

`/v1/packs/manifest.json` and `/v1/packs/{state}.srsl` serve the per-state speed-limit packs that
the **Speed-limit packs: publish** workflow builds monthly and uploads to R2 (format and setup in
[docs/speed-limit-packs.md](../../docs/speed-limit-packs.md)). They need the app token and count
toward the same per-client rate limit; the request says only which state. The bucket holds
`v1/manifest.json`, `v1/{state}.srsl` and `v1/{state}.srsl.gz`. When the phone accepts gzip, the
`.gz` object is sent as stored with `Content-Encoding: gzip` (`encodeBody: "manual"`), so its HTTP
stack inflates it; `?encoding=identity` gets the raw object. Reads through the binding have no
egress fee; each download is one R2 Class B read (10 million a month are free).

The binding is commented out in `wrangler.toml`: a binding to a bucket that doesn't exist fails
the deploy. Until the owner creates the bucket and uncomments it, these routes answer 404 and the
app keeps using `/v1/speedlimit`.

## Set the secrets

From `workers/relay/`, signed in with `npx wrangler login` (or with `CLOUDFLARE_API_TOKEN` set):

```sh
npx wrangler secret put UPSTREAM_API_KEY   # paste the Geoapify API key
npx wrangler secret put APP_TOKEN          # paste a long random string, e.g. from `openssl rand -hex 32`
npx wrangler secret put LOCATIONIQ_API_KEY # optional: search backup (LocationIQ access token)
npx wrangler secret put ORS_API_KEY        # optional: routing backup (openrouteservice key)
npx wrangler secret put TOMTOM_API_KEY     # optional: business-search fallback (TomTom key)
npx wrangler secret put DIAG_TOKEN         # optional: smoke-test diagnostics, e.g. `openssl rand -hex 32`
```

Put the same `APP_TOKEN` in the app build as its relay token. Rotating it means shipping an app update, so keep the old value until the old builds age out.

## Deploy

Locally:

```sh
cd workers/relay
npx wrangler deploy --dry-run --outdir dist   # build check, needs no Cloudflare account
npx wrangler deploy
```

From GitHub: run the **Deploy relay** workflow (`.github/workflows/relay-deploy.yml`) by hand. It needs these repository secrets:

- `CLOUDFLARE_API_TOKEN`: a token with the "Edit Cloudflare Workers" template permissions;
- `CLOUDFLARE_ACCOUNT_ID`.

The Worker secrets above are set once with `wrangler secret put` and survive deploys.

The `namespace_id`s of the rate limiters (`7001` and `7002`) only have to be unique within the Cloudflare account. Change them if the account already uses those numbers.

The workflow deploys only from `main` (any other branch fails) and runs in the GitHub environment `production`. Create that environment (Settings, Environments) with a deployment-branch rule allowing only `main`, ideally with a required reviewer, and add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to it as environment secrets. The `if` in the workflow alone is not enough: a branch can carry its own copy of the workflow without it, so the environment's branch rule is what holds. The data workflows (`places-index.yml`, `speed-limit-packs-publish.yml`) still use the repository-level copies of those secrets.

## Check a deploy

Run the **Relay smoke test** workflow (`.github/workflows/relay-smoke.yml`) by hand after a deploy or a key change. It calls the deployed relay (the repository variable `EXPO_PUBLIC_RELAY_URL`, with the secret `EXPO_PUBLIC_RELAY_TOKEN`) the way the app does: a route across San Francisco without and with two `exclude_locations`, a route with no road between its points, an autocomplete, a reverse lookup, a category search for gas near San Francisco (`/v1/places`, 1 credit), a street search that prints result categories, a name search (`/v1/placename`, 1 credit) and a speed-limit trace on I-5 (`/v1/speedlimit`, 1 credit). It checks that the answers have the fields the app reads, prints only summaries (status, route count, maneuvers, distance, first maneuver types, result count, first label) and fails if any call fails. A run should cost under 10 Geoapify credits (see the credit note above).

**Backups only.** With the input `backups` set to true, the workflow also calls LocationIQ and openrouteservice **directly** (not through the relay) with the repository secrets `LOCATIONIQ_API_KEY` and `ORS_API_KEY`, the same values as the Worker secrets, which GitHub cannot read from Cloudflare. It checks a LocationIQ autocomplete, search and reverse lookup, probes Nearby (whether the free key may use it, for a future category-search backup), and asks openrouteservice for a GeoJSON route in San Francisco with and without one 20 m avoid square, printing only summaries. It costs about 4 LocationIQ requests and 2 openrouteservice requests, and no Geoapify credits. Without those secrets the step says so and passes. The relay's own switch-over can only be seen live when Geoapify actually fails.

Parts of the Geoapify translation are built from the docs alone and can only be confirmed against the live API. The smoke test covers them: that several `location:` avoids in one `avoid` parameter are accepted, the maneuver type names, the units of step distances with `units=imperial`, and the answer when there is no route (a route from Honolulu, on Oahu, to Kahului, on Maui, must come back as `upstream_rejected`; a warning means the no-route message was not recognised).

### Diagnostics

The failure `detail` of a `/v1/route` 400 or `/v1/speedlimit` 502, and the `X-Sightroute-Cache` header, are sent only to a request whose `X-Sightroute-Diagnostics` header matches the Worker secret `DIAG_TOKEN` (compared in constant time, surrounding spaces ignored). Without that secret no request gets them, and the app never sends the header. The smoke test sends it from the repository secret `RELAY_DIAG_TOKEN`, which must hold the same value; without it the smoke test still runs, but prints no `detail` and skips the cache check.

## Develop

```sh
npm test -w @sightroute/relay        # Vitest, with fetch stubbed
npm run typecheck -w @sightroute/relay
npm run dev -w @sightroute/relay     # wrangler dev; put secrets for it in workers/relay/.dev.vars (git-ignored)
```
