# Lane guidance: research note

Status: **not built.** Sightroute's live routing provider, Geoapify, does not return lane guidance.
This note records what was checked (December 2026), the sources, and the options if we want it later.

## What Geoapify returns

The Routing API has no lane guidance: no lanes per maneuver, no list of lanes that are valid for the
turn, and no turn arrows (indications).

- The `details` parameter takes `instruction_details`, `route_details`, `elevation`,
  `admin_areas`, `polyline5` and `polyline6`. None of them is about lanes.
- The only lane field anywhere in the response is `lane_count` on a step (a road segment), and only
  with `details=route_details`. It is a plain number of lanes on that segment. It says nothing about
  which lane turns where, so it cannot drive a lane strip. `route_details` costs 1 more credit per
  waypoint pair. Sightroute already asks for it when the speed-limit sign is on.
- The `StepInstruction` object (with `instruction_details`) has `text`, `type`,
  `transition_instruction`, `pre_transition_instruction`, `post_transition_instruction`, `streets`,
  `exitNumber`, `exitRoadName`, `exitTowards`, `contains_next_instruction` and `roundabout_exit`.
  None of these is about lanes.
- The `LegStep` description in the docs says a step contains "lane guidance for part of the direction".
  No field in the docs table or the OpenAPI spec matches that phrase. We read it as loose wording
  for `lane_count`.
- The turn-by-turn how-to page and the Map Matching spec don't mention lanes either. Map Matching has
  the same `lane_count`.

Not verified live: the relay's Geoapify key lives only in Cloudflare, and
`workers/relay/tests/fixtures/geoapify-route-details.json` was built by hand from the docs, not
captured. A live `route_details` response could carry an undocumented field. Nothing in the docs
suggests it does.

Sources:

- Routing API docs: <https://apidocs.geoapify.com/docs/routing/>. See the `details` parameter, the
  `LegStep` and `StepInstruction` tables, and "How Routing credits are calculated".
- Routing API OpenAPI spec, version 1.2.2:
  <https://apidocs.geoapify.com/assets/openapi/specs/routing/routing-api-openapi-specs.json>. The
  `details` enum has the six values above, and `lane_count` is the only property with "lane" in its
  name.
- Turn-by-turn how-to: <https://apidocs.geoapify.com/how-to/routing/turn-by-turn-directions/>
- Map Matching OpenAPI spec:
  <https://apidocs.geoapify.com/assets/openapi/specs/map-matching/map-matching-api-openapi-specs.json>

## The format to aim for

Valhalla has lane guidance. With the request option `turn_lanes: true`, each maneuver can carry
`lanes: [{directions, valid?, active?}]`. Each field is a bitmask:

| Value | Meaning      |
| ----- | ------------ |
| 1     | None         |
| 2     | Through      |
| 4     | SharpLeft    |
| 8     | Left         |
| 16    | SlightLeft   |
| 32    | SlightRight  |
| 64    | Right        |
| 128   | SharpRight   |
| 256   | Reverse      |
| 512   | MergeToLeft  |
| 1024  | MergeToRight |

- A `valid` lane can be used at the start of the maneuver but may need more lane changes later.
- An `active` lane is the best lane for the maneuver.

Source: <https://github.com/valhalla/valhalla/blob/master/docs/docs/api/route/api-reference.md>,
under "Other request options" and "A `lanes` includes". Whichever option we choose should produce
this shape on `Maneuver`. The app only speaks Valhalla, so the core types and the lane strip would
not depend on where the data comes from.

## Options

1. **Self-hosted Valhalla, through the relay's `valhalla` mode.** This is the most complete option.
   Valhalla builds lanes from OSM `turn:lanes` while it builds its tiles. The relay already passes
   requests and answers through unchanged in this mode, with one gap: `sanitizeRouteBody`
   (`workers/relay/src/sanitize.ts`) keeps only listed keys, so it would drop `turn_lanes`. It would
   need the same treatment as `speed_limits`: pass a literal `true`. The cost is running a server
   with tiles for the whole US, a different scale of operation from the Geoapify free plan.
   Coverage would be whatever OSM has tagged.
2. **OSM `turn:lanes` looked up on the device.** Ship a lane dataset next to the camera dataset,
   for example nodes at junction approaches with the `turn:lanes` string of the incoming way, plus
   that way's last 50 to 100 m of geometry. Near each maneuver, the app would match its route shape
   to the incoming way and pick lanes whose arrows include the maneuver's direction.
   - Geoapify returns no OSM way ids, so the matching is geometric. It needs care at complex
     interchanges, where valid lanes are what drivers need most and a wrong answer is worst.
   - The route never leaves the phone, so this fits the privacy design.
   - Size is not measured. A current count was not available (taginfo was not reachable from the
     research session). The only figure found was about 47k uses worldwide, and it dates from 2013,
     so it is far out of date. The camera dataset (`cameras.v1.camdata`) is 7.4 MB for scale. To size
     it, extend `tools/camera-data` with an Overpass count over the US, such as
     `[out:json][timeout:600];area["ISO3166-1"="US"]->.us;way(area.us)["highway"]["turn:lanes"];out count;`
     (run it for `turn:lanes:forward` and `turn:lanes:backward` as well), and then encode a sample to
     estimate bytes per approach.
   - This is the most work: a pipeline, a codec, matching and tests. Results would be only as good
     as OSM's tagging, which is uneven outside big cities.
3. **Fetch `turn:lanes` along the route when it is planned**, from Overpass or through the relay.
   This is simpler than option 2, but it sends the route corridor to a third party, or to the relay
   and then a third party. That breaks the "send as little as possible" rule in
   `docs/architecture.md`. Not recommended.
4. **Use `lane_count` only.** This could say "4 lanes" but cannot say which lanes to use. It is not
   lane guidance. Not recommended.
5. **Another hosted provider.** Mapbox Directions and TomTom Routing return lane guidance. Using
   either means a new provider adapter, new terms and new pricing. Stadia Maps and other hosted
   Valhalla services may support `turn_lanes`; check their docs and terms before considering one.

Recommendation: wait. If lane guidance becomes a priority, size option 2 with the Overpass count
first. If the dataset is small enough to bundle, it keeps the privacy model. Otherwise option 1 is
the clean path.
