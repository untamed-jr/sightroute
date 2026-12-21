# Changelog

## [0.4.1](https://github.com/untamed-jr/sightroute/compare/v0.4.0...v0.4.1) (2026-12-21)


### Bug Fixes

* **relay:** interpolate the smoke test's I-5 trace and print 502 detail ([186a2d7](https://github.com/untamed-jr/sightroute/commit/186a2d7cf7bc3f9719c052641fc5c66ed193a978))
* **relay:** say why /v1/speedlimit answered 502 ([b93d077](https://github.com/untamed-jr/sightroute/commit/b93d077b859ae33c4a083642e922a1d36449906c))

## [0.4.0](https://github.com/untamed-jr/sightroute/compare/v0.3.0...v0.4.0) (2026-12-21)


### Features

* **core:** plan routes with stops as one multi-leg route ([ad4adb8](https://github.com/untamed-jr/sightroute/commit/ad4adb81bf461d9cda5f543752d97e3473f19b8e))
* **core:** reuse the identical first route request across plans ([384e718](https://github.com/untamed-jr/sightroute/commit/384e71892c16da164492191cb6dd2fbaf25d2e4b))
* **core:** speak distances in Spanish and ask the router for a language ([141b1c8](https://github.com/untamed-jr/sightroute/commit/141b1c88ca1de322714963ef19a425e15d6a795f))
* **mobile:** add a camera-density heat map to Map layers ([14d14bb](https://github.com/untamed-jr/sightroute/commit/14d14bbe0af1530829424acfcd1372393f123007))
* **mobile:** add accessibility settings for large guidance and shaped pins ([dabf2ef](https://github.com/untamed-jr/sightroute/commit/dabf2ef425de9e1f8c361182f1ed8f08376fd7a5))
* **mobile:** add Settings → Offline speed limits ([2219bdc](https://github.com/untamed-jr/sightroute/commit/2219bdc142bb42dd45455dd6adfd02f4e787823a))
* **mobile:** add Siri and Shortcuts actions and iOS widgets behind build flags ([4d98c2c](https://github.com/untamed-jr/sightroute/commit/4d98c2c54fec5b8a17cb58746100659b35609261))
* **mobile:** add Spanish with a language setting and Spanish voice guidance ([061e88f](https://github.com/untamed-jr/sightroute/commit/061e88fcbc92993dbd90d6f3cfb26db6e6132b58))
* **mobile:** add, reorder and drive through stops on a trip ([cfbf182](https://github.com/untamed-jr/sightroute/commit/cfbf182553957fb90be8237076c0daaf09b23869))
* **mobile:** carry trip stops through planning and guidance ([c4805d4](https://github.com/untamed-jr/sightroute/commit/c4805d4f1383f67ca48c6d6025f1e8faafbef7d5))
* **mobile:** compare the fastest and Privacy routes on the route preview ([727d2ac](https://github.com/untamed-jr/sightroute/commit/727d2acb761344e172720b379e9b2efa9027c13c))
* **mobile:** credit LocationIQ and openrouteservice as the busy-time backups ([05dde7d](https://github.com/untamed-jr/sightroute/commit/05dde7d32c17ee283d2d3ec321939f74a6e59359))
* **mobile:** draw shape-coded camera pins on the map when the setting is on ([bb92b5e](https://github.com/untamed-jr/sightroute/commit/bb92b5eb7c3c8ffceffa0432058f5fbf23f6f959))
* **mobile:** find businesses by name when search finds none ([b5c12da](https://github.com/untamed-jr/sightroute/commit/b5c12da05be2e0c3091bebc84af7e9b62ac4c01b))
* **mobile:** keep a coordinate-free snapshot for the widgets ([40f1f07](https://github.com/untamed-jr/sightroute/commit/40f1f07b4f6e23c539e1def747e840cfb0aa3179))
* **mobile:** keep the plan's start when the next fix is GPS jitter ([0b1f0c2](https://github.com/untamed-jr/sightroute/commit/0b1f0c2f130027d94694078d2d38b3d251f22451))
* **mobile:** make the trip guidance much larger with Extra-large guidance text ([92bb14d](https://github.com/untamed-jr/sightroute/commit/92bb14d631ff77a8355ddeddb1cee31fff326299))
* **mobile:** open Privacy route home, work, Drive and nearby cameras from a link ([e118cf7](https://github.com/untamed-jr/sightroute/commit/e118cf739988ce000fc0ff412b3252a46b612bda))
* **mobile:** post camera alerts to Apple Watch and the Lock Screen ([b9cf134](https://github.com/untamed-jr/sightroute/commit/b9cf1349581711ad9917bbb509847409ddc52fc2))
* **mobile:** read speed limits from on-phone packs before the live lookup ([1a2baf6](https://github.com/untamed-jr/sightroute/commit/1a2baf60002063de71e2959fd5a837acf9beeb9c))
* **mobile:** remember recent search answers for the session ([185a36c](https://github.com/untamed-jr/sightroute/commit/185a36c01718854434fb10146f76fbef6830337c))
* **mobile:** show the camera pin shapes in lists, sheets, alerts and route cards ([390b07b](https://github.com/untamed-jr/sightroute/commit/390b07b5fde5c414d0d9e54981acbd5423534ec4))
* **mobile:** speed limit for the road you're on in Drive mode and off route ([245f9de](https://github.com/untamed-jr/sightroute/commit/245f9de6514506ffcd2b240aab15e2763d780f6c))
* **mobile:** translate the iOS location prompt and declare English and Spanish ([5bc5f97](https://github.com/untamed-jr/sightroute/commit/5bc5f9713646c8821b48351578a3d91644208413))
* **places:** add Overture business index builder and relay reader ([9c3f1f4](https://github.com/untamed-jr/sightroute/commit/9c3f1f478817f81761a6b374acacd3e2a058b558))
* **relay:** accept up to 3 stops per route and document their cost ([297efba](https://github.com/untamed-jr/sightroute/commit/297efba775bdacdafd0808d5d47c2b018f2b803a))
* **relay:** add /v1/business with Overture index and TomTom fallback ([c98cf54](https://github.com/untamed-jr/sightroute/commit/c98cf54a09c3d2dbdc52cb66fd6b6dfe0d0f063d))
* **relay:** cache search answers at the edge for an hour ([5759530](https://github.com/untamed-jr/sightroute/commit/5759530527e29d42b6ce06341013e7bd0c891937))
* **relay:** fail over to LocationIQ and openrouteservice when Geoapify is out ([2734ac5](https://github.com/untamed-jr/sightroute/commit/2734ac589dd3cd5685ef2404af28655dbf9cd391))
* **relay:** pass Spanish through to Geoapify search, reverse and places ([7046cb1](https://github.com/untamed-jr/sightroute/commit/7046cb1c031233c1bdcfcddea8d8c53b61e6a5d6))
* **relay:** serve speed-limit packs from an optional R2 bucket ([a99690f](https://github.com/untamed-jr/sightroute/commit/a99690f9321c81675bee921523f4559ece6b55a9))
* **relay:** speed limit from a short trace, and business search by name ([3e50e89](https://github.com/untamed-jr/sightroute/commit/3e50e8920d455e07d5b5eff268a67e4e3e9e6c5e))
* **search:** show business results from the relay's business search ([3e9f85b](https://github.com/untamed-jr/sightroute/commit/3e9f85b8a7a3deb65413802ad800c17d0f8eb013))
* **speed-limits:** build per-state speed-limit packs from OpenStreetMap ([75d3c24](https://github.com/untamed-jr/sightroute/commit/75d3c24d16c68e527ee24a82105eafe1a49c0a9f))
* **speed-limits:** let nearestLimit skip roads off the heading ([a96c034](https://github.com/untamed-jr/sightroute/commit/a96c034eab2f65b5741e87be445daaffc0117a3b))
* **speed-limits:** write a manifest of all state packs ([59799b9](https://github.com/untamed-jr/sightroute/commit/59799b9bc3993dc3e73b3f2fdff14a6a99485ceb))


### Bug Fixes

* catch turns right after a speed-limit answer, and run name search from the search screen ([96cb101](https://github.com/untamed-jr/sightroute/commit/96cb101c072973867f87881b9fa9fa77e36958b4))
* **core:** say "una milla" and "un kilómetro" in spoken Spanish ([51e859a](https://github.com/untamed-jr/sightroute/commit/51e859a209c6096eadbe2b6661b033d093720e55))
* **mobile:** build CarPlay and Live Activity strings when used, not at import ([ded9ca4](https://github.com/untamed-jr/sightroute/commit/ded9ca4bd85345c1812284f08399fbdfef03f0e9))
* **mobile:** camera notifications follow the Sound setting and never double up ([39c5126](https://github.com/untamed-jr/sightroute/commit/39c5126ab474f32e289da17a63fc437c9b419ba7))
* **mobile:** close screen reader gaps on the 0.3.0 screens ([2f95040](https://github.com/untamed-jr/sightroute/commit/2f95040e29519133b6245d297a310d172cf9d3e3))
* **mobile:** don't plan routes under a trip being driven ([046b4e5](https://github.com/untamed-jr/sightroute/commit/046b4e55b8521e953ed3db97ed4a7d45b666f71d))
* **mobile:** follow a language change without remounting the screens ([61e670e](https://github.com/untamed-jr/sightroute/commit/61e670efe350cfaea64f4fa5539ca774db855648))
* **mobile:** Go never starts the fastest plan with Privacy route on through stops ([c9c1904](https://github.com/untamed-jr/sightroute/commit/c9c1904a5e6416a0c961323bfcb98c4294dda3b3))
* **mobile:** keep map in view with large guidance, and never shrink text ([9379608](https://github.com/untamed-jr/sightroute/commit/93796081df6ce56d9cd3c3ee49d324b8c0c86a71))
* **mobile:** keep the fastest route when a comparison can't find a Privacy route ([cbd65d9](https://github.com/untamed-jr/sightroute/commit/cbd65d919c9e7fcd9d67be26af5efd7ed66ed3a5))
* **mobile:** link expo-notifications on iOS only and clear stale camera notifications ([7ea5333](https://github.com/untamed-jr/sightroute/commit/7ea53333a7a67c7391af3522597468599a880c60))
* **mobile:** links from outside the app never plan, send or track without a tap ([62d122b](https://github.com/untamed-jr/sightroute/commit/62d122b8ae63b7a9b710550603d79316fc3e02d2))
* **mobile:** make pack speed limits robust to stops, failures and startup ([b4e9ab2](https://github.com/untamed-jr/sightroute/commit/b4e9ab24096fd0adf77c4d8ac863d5fdb55e1e35))
* **mobile:** never hold a trip on a stop it drove past, and name each stop ([eca9935](https://github.com/untamed-jr/sightroute/commit/eca99353a185173da4ad90fc77cb6a29847f6646))
* **mobile:** never save a stop to recent searches ([89b6f05](https://github.com/untamed-jr/sightroute/commit/89b6f0593238a6a5f801aebe7daff183aeaadde7))
* **mobile:** plan for the trip's current stops, and only the fastest after a stop edit ([168b889](https://github.com/untamed-jr/sightroute/commit/168b8899d48abafdc5b54821a3bbe33fc2122a3b))
* **mobile:** re-plan the route preview when the app language changes ([4823748](https://github.com/untamed-jr/sightroute/commit/4823748beb5360f97d9c2c011e960e5924b2dcb5))
* **mobile:** show camera pins fully again when the heat map is turned off ([219896c](https://github.com/untamed-jr/sightroute/commit/219896c4bc276ad10afd2178ef85462822fa9c32))
* **relay:** rest Geoapify only after quota answers and real errors ([1e8c74d](https://github.com/untamed-jr/sightroute/commit/1e8c74d427a029294eb059ab305b8b7b934f8d84))
* **search:** keep TomTom results out of storage and CarPlay ([820dc93](https://github.com/untamed-jr/sightroute/commit/820dc933867e7954b214830966553cbe253f4c81))
* **speed-limits:** clearer point counts, US rate fallback, timeout slack ([8d47e13](https://github.com/untamed-jr/sightroute/commit/8d47e13e5a8515a9bdb7e14e61ca0eb1628cf6ff))


### Performance Improvements

* **speed-limits:** skip roads out of reach before their segments ([4c0b9cf](https://github.com/untamed-jr/sightroute/commit/4c0b9cf4acaa8556adb8c20999b778e31b565306))

## [0.3.0](https://github.com/untamed-jr/sightroute/compare/v0.2.1...v0.3.0) (2026-12-20)


### Features

* **core:** add place categories and sort places by distance ([94d1329](https://github.com/untamed-jr/sightroute/commit/94d1329920f066fc0c78387628289eae232db672))
* **core:** carry optional speed limits on routes ([de53f78](https://github.com/untamed-jr/sightroute/commit/de53f78730af8b8088cdf069d21500268cc4efd8))
* **core:** let a route request avoid tolls, highways and ferries ([ee244ee](https://github.com/untamed-jr/sightroute/commit/ee244ee122c7d579db69e4f4b2091837e0985bca))
* **mobile:** add driving settings and ask for speed limits when the sign is on ([3a7f7ed](https://github.com/untamed-jr/sightroute/commit/3a7f7ede998a9439405dd2c0f69684f299e7f492))
* **mobile:** add on-device parking spot and report stores ([6e376f5](https://github.com/untamed-jr/sightroute/commit/6e376f51f3d1f2ffed5c64b6635dacca6ebff2b1))
* **mobile:** add OSM note client and report rate limit ([6ce7224](https://github.com/untamed-jr/sightroute/commit/6ce7224d3e367e0df0d8a8b5b8426fc2a2aba20c))
* **mobile:** add Route options to avoid tolls, highways and ferries ([1b51ea8](https://github.com/untamed-jr/sightroute/commit/1b51ea82c50839cfabd85a8e56b070e90135527f))
* **mobile:** add the CarPlay native module, scene and build flag ([a5773a4](https://github.com/untamed-jr/sightroute/commit/a5773a43a343bb8c2c06b8ee5cb472d67e80959f))
* **mobile:** add the Live Activity native module, widget extension and build flag ([56d944f](https://github.com/untamed-jr/sightroute/commit/56d944fc5616cad2581230040319c5b7d1e63c72))
* **mobile:** bundle the Daylight and Night drive map styles ([f85bb22](https://github.com/untamed-jr/sightroute/commit/f85bb22855b01e672da0a4411d2255eab5b132f9))
* **mobile:** camera pins, route and turn banner in the new looks ([f3a3a4d](https://github.com/untamed-jr/sightroute/commit/f3a3a4d672c3f53a0f1d27dd1d97207832f02cfd))
* **mobile:** choose a vehicle marker and speed limit warnings in Settings ([1419a0e](https://github.com/untamed-jr/sightroute/commit/1419a0e02429aa6298ca95d643bf6019f874ac66))
* **mobile:** Daylight and Night drive theme colors ([ab7ce2d](https://github.com/untamed-jr/sightroute/commit/ab7ce2d5263623b7c07266d343d544d3a570285d))
* **mobile:** decide what the Live Activity shows and when to update it ([1582606](https://github.com/untamed-jr/sightroute/commit/1582606a455a104d22d4421aac12cafc8133856d))
* **mobile:** drive CarPlay from the app's search, planner and trip ([3a093af](https://github.com/untamed-jr/sightroute/commit/3a093af08e8b4d6dac3046df85af9a37a97bd6d2))
* **mobile:** report cameras to OpenStreetMap and save where I parked ([f129b58](https://github.com/untamed-jr/sightroute/commit/f129b58f8a0379d72680bb7b422969003cb9c9b8))
* **mobile:** search nearby places by category ([fc11921](https://github.com/untamed-jr/sightroute/commit/fc11921a49be467621b3ad78273f6e4793a613e0))
* **mobile:** share route planning, search and guidance helpers for CarPlay ([2faff4a](https://github.com/untamed-jr/sightroute/commit/2faff4a5365c860522c982568ad1b041bfa0007b))
* **mobile:** share your arrival time from the trip screen ([5421c0a](https://github.com/untamed-jr/sightroute/commit/5421c0a3269cbd6bbbb4e73334a3a3b17e4cdf53))
* **mobile:** show a trip summary when a trip ends ([a699060](https://github.com/untamed-jr/sightroute/commit/a699060480f529f60b6dc5245e78fe246e2785eb))
* **mobile:** show the speed limit and your speed while navigating ([ba1c3f6](https://github.com/untamed-jr/sightroute/commit/ba1c3f622502daf5db0d76e91ee197fef9d90627))
* **mobile:** show the trip as a Live Activity, with a setting to turn it off ([af6ae4c](https://github.com/untamed-jr/sightroute/commit/af6ae4c9222837de086aaad8dd8fd9d0d12376f0))
* **mobile:** use Inter in both looks ([21ea860](https://github.com/untamed-jr/sightroute/commit/21ea860531ceb31a1a1af548f516eb9614764057))
* **mobile:** zoom the trip maps by speed and turns, and draw the chosen vehicle ([80a88d2](https://github.com/untamed-jr/sightroute/commit/80a88d2230bde92c60e237e8b9dac2af5cd8897d))
* **relay:** add /v1/places for category search near a point ([e6b4bda](https://github.com/untamed-jr/sightroute/commit/e6b4bda35664ba789fcbafc8fc583d9e7fd7c91f))
* **relay:** pass tolls, highways and ferries avoids to Geoapify ([0759f77](https://github.com/untamed-jr/sightroute/commit/0759f77c968870a10f3f627027f1e3185dd237ed))
* **relay:** return speed limits when the app asks for them ([93a6767](https://github.com/untamed-jr/sightroute/commit/93a6767b71ac2e4afe16f61a9285e4df04e3854a))


### Bug Fixes

* **mobile:** count passed cameras the way the route preview counts them ([664c123](https://github.com/untamed-jr/sightroute/commit/664c123d87e2e0e2248891c3e5fb00ede93f5499))
* **mobile:** draw the dot until the vehicle's course is known ([b875953](https://github.com/untamed-jr/sightroute/commit/b87595362837e21c58cea7d7b630ae736f006e4d))
* **mobile:** find nearby places from a recent or fresh fix ([6e3e734](https://github.com/untamed-jr/sightroute/commit/6e3e7343f25dd4cd4cf86e7a2cc1892bddc813ee))
* **mobile:** hold the zoom step under Reduce Motion while speed jitters ([3941e23](https://github.com/untamed-jr/sightroute/commit/3941e232a682516fd19fd677024063d9cc58b5e0))
* **mobile:** import the CarPlay pod internally and format the Swift ([6133ea0](https://github.com/untamed-jr/sightroute/commit/6133ea0cbb1297ca4e907713edff363cd61598c4))
* **mobile:** keep a newer trip's Live Activity when an older trip's session ends ([a254ba6](https://github.com/untamed-jr/sightroute/commit/a254ba67250e695882c385f06a6387c8cfc00ff4))
* **mobile:** keep the report pin visible on a rotated map ([9d69077](https://github.com/untamed-jr/sightroute/commit/9d6907765afd259a94e66bc97ff4662b38973000))
* **mobile:** legible pins, puck, splash and speed readout in both looks ([3243387](https://github.com/untamed-jr/sightroute/commit/32433873e86b8a47b1dd8e7875c44d14bdee1b99))
* **mobile:** let CarPlay start a trip while the phone shows the last arrival ([481e012](https://github.com/untamed-jr/sightroute/commit/481e01233ce27787dac18c90724dcf825ff8f5e0))
* **mobile:** pin camera reports at the map's middle, never the user's own location ([deb7d17](https://github.com/untamed-jr/sightroute/commit/deb7d17efeb14607d8c0d9eda0f87f817b99df0f))
* **mobile:** re-plan the preview when the speed limit sign is turned on ([5faa6e0](https://github.com/untamed-jr/sightroute/commit/5faa6e09c509134eb2d6721be487c04c89d9cb39))
* **mobile:** remove an expired parking spot from storage when the app loads ([d9da99f](https://github.com/untamed-jr/sightroute/commit/d9da99ff36ae0e5e4a2e37e4d55d2c527b1323b9))
* **mobile:** save the parking spot where the car stopped, not the destination's point ([56125d9](https://github.com/untamed-jr/sightroute/commit/56125d9a877799c887189776591b943b24f92f2a))
* **mobile:** start CarPlay only in builds made with the CarPlay flag ([2e9eb48](https://github.com/untamed-jr/sightroute/commit/2e9eb489d4d270d9c14ab349707cd1b3515eb9a6))
* **relay:** convert Geoapify's km/h speed limits to posted mph ([53339d0](https://github.com/untamed-jr/sightroute/commit/53339d06f1af1783fd1790154f25bc066be2ed10))

## [0.2.1](https://github.com/untamed-jr/sightroute/compare/v0.2.0...v0.2.1) (2026-12-19)


### Bug Fixes

* **core:** retry a failed Privacy route round once ([2fea0a4](https://github.com/untamed-jr/sightroute/commit/2fea0a48944e5088949ee35b65021a692b5c66f9))
* **mobile:** say why a Privacy route search stopped ([2933bef](https://github.com/untamed-jr/sightroute/commit/2933befa1119d6019453963ab5d504656f4f15bd))
* **relay:** allow 180 requests a minute per client ([30c3dcd](https://github.com/untamed-jr/sightroute/commit/30c3dcdd59b17b0aceb1f166575113f8b84ffdb7))

## [0.2.0](https://github.com/untamed-jr/sightroute/compare/v0.1.0...v0.2.0) (2026-12-18)


### Features

* **brand:** replace the eye mark with the shield-and-eye logo ([3c5ee91](https://github.com/untamed-jr/sightroute/commit/3c5ee91e9dc80a0002bfb29dfa570c2449037a8d))
* **mobile:** credit Geoapify next to routes and search results ([e746a57](https://github.com/untamed-jr/sightroute/commit/e746a57848b215774bc53d3e4cdcd92b58bdd675))
* **relay:** switch the upstream to Geoapify ([403110b](https://github.com/untamed-jr/sightroute/commit/403110b930cca46e0f7e51840521e7a88813ec7e))


### Bug Fixes

* **core:** avoid cameras at their point on the route, not their mapped spot ([c3fdc13](https://github.com/untamed-jr/sightroute/commit/c3fdc135ed5276401b295d722e10410c3dd90934))
* **core:** search up to six avoidance rounds for a Privacy route ([36499ac](https://github.com/untamed-jr/sightroute/commit/36499acd5796c28f5c98cc1f198ce4677ed17e3f))
* **mobile:** stop saying searches are never stored ([45d251c](https://github.com/untamed-jr/sightroute/commit/45d251cd8a094ef7fdc74e8d9abbea42bf1ca07b))
* **relay:** read Geoapify distance units regardless of case ([802153a](https://github.com/untamed-jr/sightroute/commit/802153a62ad5a4ad46e3180d79ec19c8545c1b1f))

## 0.1.0 (2026-12-18)


### Features

* **brand:** add Sightroute mark, wordmark, lockups and rendered app icons ([b5d157f](https://github.com/untamed-jr/DeFlock/commit/b5d157f2149ccdf51d6f30f55ca880aeec430e6e))
* **core:** add geo, matching, routing adapters, planner, progress and alerts ([8b6aee9](https://github.com/untamed-jr/DeFlock/commit/8b6aee95ce8b5cd945548452cf8e03ee7dd9df36))
* **core:** add shared types and camera dataset codec ([79212ae](https://github.com/untamed-jr/DeFlock/commit/79212aee08c4111e263712e0e5652571f3e0ece5))
* **core:** carry camera operator in the compact dataset via a lookup table ([932f41d](https://github.com/untamed-jr/DeFlock/commit/932f41d9790476222b9594555260563f5eb46b75))
* **data:** add camera dataset tool and nightly Pages publish ([3549060](https://github.com/untamed-jr/DeFlock/commit/3549060e6b1cfd5f4e449036dc1487b85d8a6b3c))
* **mobile:** add app shell with theme, settings, onboarding and about ([1daf2ae](https://github.com/untamed-jr/DeFlock/commit/1daf2ae8c9f8f9976274352fee6198186a45726a))
* **mobile:** add fold-posture module and adaptive foldable layout ([fded814](https://github.com/untamed-jr/DeFlock/commit/fded814fd09288fb3fa2948d57132caafed6c60a))
* **mobile:** add map home, camera layer and camera data loading ([dc1d12b](https://github.com/untamed-jr/DeFlock/commit/dc1d12bd5c3771258116dea168abd7fccc6f1020))
* **mobile:** add relay client, search, route preview and Privacy route ([b2a6cb7](https://github.com/untamed-jr/DeFlock/commit/b2a6cb7fd9335b4008d31b6b031743380859a715))
* **mobile:** add trip store and contracts for camera index and relay client ([f9f0e5f](https://github.com/untamed-jr/DeFlock/commit/f9f0e5f86b15d55e96c79018f8e1788547373bc3))
* **mobile:** add turn-by-turn navigation, Drive mode and camera alerts ([cef67ab](https://github.com/untamed-jr/DeFlock/commit/cef67abf60c88ffcf82ea4023b20d5e12e2126ed))
* **mobile:** ask for notification permission when a trip starts on Android 13+ ([b5cda2a](https://github.com/untamed-jr/DeFlock/commit/b5cda2a02561a40b349ba404cf749f12fa47f99f))
* **mobile:** put search in the adaptive shell ([bbf8724](https://github.com/untamed-jr/DeFlock/commit/bbf8724a7ae90d8b33978aa59297810f701f939c))
* **mobile:** remember the last Privacy route choice ([92c321b](https://github.com/untamed-jr/DeFlock/commit/92c321b61ab82f84248c93d3d988ab794b23395d))
* **mobile:** say on the route card when a Privacy route search couldn't finish ([4ebeaef](https://github.com/untamed-jr/DeFlock/commit/4ebeaef9e663e97960abf552448236a9c1bec923))
* **mobile:** separate what the map shows from what alerts ([428a4eb](https://github.com/untamed-jr/DeFlock/commit/428a4eb43cc0b7509e65632979818d22b9c2d707))
* **relay:** add no-logging privacy relay Worker ([82c98fc](https://github.com/untamed-jr/DeFlock/commit/82c98fcc9143de42e05d3f21fc5658b4b434169e))
* **site:** add landing, privacy policy, terms, support and 404 pages ([e303391](https://github.com/untamed-jr/DeFlock/commit/e303391476a26eb20b5e043e4d259b7359269cde))


### Bug Fixes

* **alerts:** filter route cameras inside the alert engine so none are missed ([416e188](https://github.com/untamed-jr/DeFlock/commit/416e1887d1597a11d6bf771b749f7f8bd60f7786))
* **alerts:** keep alert state when camera data refreshes mid-trip ([472ee4a](https://github.com/untamed-jr/DeFlock/commit/472ee4aa19d224b5ba10f86a0ed6986d96873a19))
* **camera-data:** try Overpass mirrors and never leave the site without data ([5deab71](https://github.com/untamed-jr/DeFlock/commit/5deab71a1565318593c46d9dbcaf82ed62ea00ac))
* **core:** hold heading while stopped and require 2 behind fixes to pass ([4b96f36](https://github.com/untamed-jr/DeFlock/commit/4b96f3650c599bab08a81d516f36ceb7988c195f))
* **core:** hold the snap through a U-turn approach and flag unfinished privacy plans ([28d1edb](https://github.com/untamed-jr/DeFlock/commit/28d1edb3a5a809be769c507d0c62836234657c2f))
* **core:** keep route snapping on the right pass and re-alert on a second approach ([15b3743](https://github.com/untamed-jr/DeFlock/commit/15b3743cc387b2135ec29c97b48c4e7f9aafe9fc))
* **core:** parse routes with very long shapes ([b56eaa5](https://github.com/untamed-jr/DeFlock/commit/b56eaa5f6b38977296df274200044fff5e0fe0db))
* **core:** read alert types and distance per fix, export shared alert constants ([46e450b](https://github.com/untamed-jr/DeFlock/commit/46e450bd967f7ba3f3e228a2f9f97e2147ac2b92))
* **core:** reject camera datasets whose build time is not a string ([551c3b7](https://github.com/untamed-jr/DeFlock/commit/551c3b702f530c5288014c4380dff5e1a6d07041))
* **fold-posture:** make the podspec's SDK check callable under CocoaPods ([0c5f6dc](https://github.com/untamed-jr/DeFlock/commit/0c5f6dc96ecd449c76d56b104fd9f0acdaffc74b))
* **fold:** make fold posture tracking start and stop thread-safe ([20caf8f](https://github.com/untamed-jr/DeFlock/commit/20caf8f9dbb97932420d8a5f0abd53dd57ed3381))
* **mobile:** anchor phone search to the top of the window ([573faa6](https://github.com/untamed-jr/DeFlock/commit/573faa6efd0e5f2a30ada9c3bc45416de2fad0eb))
* **mobile:** declare only the permissions and background modes the app uses ([31b183a](https://github.com/untamed-jr/DeFlock/commit/31b183afb5d9731d24a95046afbf5d0523fa4905))
* **mobile:** dedupe React and add Jest types to app typecheck ([45a4930](https://github.com/untamed-jr/DeFlock/commit/45a4930da2cf6a9512e608525ee38841f442bbe2))
* **mobile:** drop a reroute that finishes after arrival ([92236e2](https://github.com/untamed-jr/DeFlock/commit/92236e205f62b9d68c5c1142623574afa888f478))
* **mobile:** filter route alerts by the state of the same fix, keep alerts across settings changes ([037f96b](https://github.com/untamed-jr/DeFlock/commit/037f96b37e39142fdb0f70cb8fb45a4aff3bd40b))
* **mobile:** filter route-mode alerts to the route and harden trip tracking ([cd0de3b](https://github.com/untamed-jr/DeFlock/commit/cd0de3b107cc412c1785906a9051bf17dcceb74c))
* **mobile:** guard future routes, AA alert text, one-write reset, dedupe React ([8516b94](https://github.com/untamed-jr/DeFlock/commit/8516b94a5fc9230f44bcb7d73b8bac69e2aecaa7))
* **mobile:** harden camera clustering, refresh and first follow ([cf9aa16](https://github.com/untamed-jr/DeFlock/commit/cf9aa167ae049dc3b192b9b64b3220f18ec59f85))
* **mobile:** keep the map credit clear of buttons and the alert ring under markers ([95f83dd](https://github.com/untamed-jr/DeFlock/commit/95f83dd0c58738626b4ea6d6933511b5d0ec5988))
* **mobile:** make no camera claims without camera data; go back without a destination ([41fdd49](https://github.com/untamed-jr/DeFlock/commit/41fdd4921eb7961fbdfbd91f5b6ba1f384d78236))
* **mobile:** no placeholder relay URL in builds ([0b2f8cf](https://github.com/untamed-jr/DeFlock/commit/0b2f8cf46349094ad44a932e46047f6f179febcc))
* **mobile:** reroute with the camera types the trip was planned with ([745b382](https://github.com/untamed-jr/DeFlock/commit/745b3826f04e4b597c4310da01d06d7cd2277270))
* **mobile:** stop trip state leaking from one trip into the next ([d5490dd](https://github.com/untamed-jr/DeFlock/commit/d5490ddbb1338bf6e66fbe10f372164594875dae))
* **mobile:** strip pre-release tag from store version and prep EAS submit config ([d0f3a19](https://github.com/untamed-jr/DeFlock/commit/d0f3a19cf6961322bb25eb63bf72f03cf747dd38))
* **nav:** retry a reroute without the heading when none starts that way ([d2b7b10](https://github.com/untamed-jr/DeFlock/commit/d2b7b10f09c95ab1c882c6112aed6e119f126b60))
* **nav:** send the direction of travel with reroutes ([96b4a22](https://github.com/untamed-jr/DeFlock/commit/96b4a228d85af03bc22d6d0021643734ec13886c))
* **relay:** validate route id and directions_options, drop unused options ([f6850b9](https://github.com/untamed-jr/DeFlock/commit/f6850b989c44e3dd65323c16363687c66b9cc74d))
* reroute without camera data, guard release builds, note relay IP check ([94c0b40](https://github.com/untamed-jr/DeFlock/commit/94c0b403eca8acd12947ef4157e1b82405ea1885))
* **site:** align privacy claims with relay code; soften route wording ([e68a765](https://github.com/untamed-jr/DeFlock/commit/e68a7650d0ffdadad5db1148eb6d231fd4bdbe67))
* **site:** state tile and location flows precisely; fix 404 skip link ([929e016](https://github.com/untamed-jr/DeFlock/commit/929e016e3199709156689678c2c9d0dff961571d))
