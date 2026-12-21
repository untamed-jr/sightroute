# Review notes (App Review and Google Play)

Part 1 is text to paste into the review notes fields. Part 2 lists the store rules we checked
and how the app's framing complies, so the owner can answer a reviewer's question quickly.
Guidelines were read on 2026-12-18. Re-read them before each major submission, because both
stores change their rules.

## 1. Text to paste

### App Store Connect → App Review Information → Notes

```text
Sightroute is a free navigation app for US drivers that shows fixed traffic and surveillance cameras on the map, gives an audible heads-up when the driver approaches one, and can plan a "Privacy route" with fewer license plate reader cameras. Its purpose is privacy and awareness.

Camera data: every camera comes from OpenStreetMap (openstreetmap.org), a public, openly licensed map (ODbL). The app shows only fixed, permanent infrastructure mapped there: automated license plate readers, speed cameras and red-light cameras. It does not show, collect or let users report police locations, DUI checkpoints, speed traps or any other temporary enforcement activity. Users can send an anonymous note about a missing or wrong camera to OpenStreetMap (a public, volunteer-reviewed map). Nothing is posted inside the app, so there is no user-generated content in the app itself.

No sign-in: the app has no accounts, so no demo login is needed. All features work immediately.

Location: the app asks for "While Using the App" only and never for "Always". UIBackgroundModes is exactly "location" and "audio" (no other modes, no microphone or motion permission).
- "location": during a trip the user starts (turn-by-turn navigation, or Drive mode, which gives camera alerts without a route), location updates keep coming when the screen is locked or another app is in front, so guidance and camera alerts keep working. The user starts the session with a tap while the app is open. iOS shows its blue location indicator for the whole session. Updates stop when the user taps End, on arrival, or when the trip screen closes. Nothing is recorded or stored.
- "audio": plays the short alert chime and spoken guidance while the screen is off or the app is in the background during a trip. The app never records audio.

Privacy: no analytics, ads, tracking or third-party SDKs that collect data. Camera alerts are computed on the device. Only the points of a requested route (start, destination and any stops), the text of a search, the location rounded to about 1 km for nearby and business results and, when the speed limit sign is shown without a route, the last few positions are sent, through our own no-log relay, to the routing and search services. Map tiles are loaded from OpenFreeMap.

Also in this build: CarPlay navigation (map, search, route preview, turn-by-turn with camera warnings), a Live Activity for the running trip, Siri/Shortcuts actions, and Home and Lock Screen widgets showing a camera count. The app is in English and Spanish.

How to test (any US location; in the Simulator use Features > Location > Freeway Drive or a custom location in a US city):
1. Finish the three onboarding cards and allow location While Using.
2. The map shows camera markers. Tap one to see its type, direction, operator (when OpenStreetMap lists one) and source. Map layers (the layers button) chooses what the map shows.
3. Tap Drive to get alerts without a route, or search an address, review the route cards, switch Privacy route on and off, and tap Go for turn-by-turn guidance.
4. Settings has "Alert me about", which chooses what alerts the user (separate from what the map shows), plus sound, voice, distance and a way to clear all on-device data. About shows OpenStreetMap attribution and the privacy policy.
5. Optional, off by default: Settings > "Alert on Apple Watch and Lock Screen". Turning it on asks for notification permission. During a trip, with the phone locked or the app in the background, each camera alert is also posted as a local notification (camera type and distance), which a paired Apple Watch shows with a tap. These are local notifications made on the device; the app does not use push notifications and sends nothing to a server.
```

Add a line if something new needs a reviewer's attention. Guideline 2.3.1(a) asks for new
features to be "described with specificity in the Notes for Review section".

### TestFlight → Test Information → Beta App Description

```text
Sightroute shows license plate reader, speed and red-light cameras from OpenStreetMap, alerts you as you approach them, and plans Privacy routes. Please test alerts while driving (passenger operating the phone), route previews with Privacy route on and off, and foldable layouts if you have an iPhone Duo.
```

### Google Play

Play Console does not have a general review notes field for production releases. Put the
location explanation in the **foreground service declaration** (`store/google-play.md`). The app
asks for foreground location only, a location foreground service and, on Android 13+, permission
to show that service's notification. Put a
short version of the paragraph above in the **App access** section only if Google asks. If a
reviewer writes in, reply with the App Store notes above.

## 2. Rules checked and how we comply

### Apple App Review Guidelines

| Guideline                                                                     | What it says (quoted or summarized)                                                                                                                                                                                          | How Sightroute complies                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [1.4.4](https://developer.apple.com/app-store/review/guidelines/#1.4.4)       | "Apps may only display DUI checkpoints that are published by law enforcement agencies, and should never encourage drunk driving or other reckless behavior such as excessive speed."                                         | No DUI checkpoints or any user-reported enforcement. Only fixed cameras mapped in OpenStreetMap. Copy never encourages speeding; it says "Always follow traffic laws".                                                                                                                                                                   |
| [1.4.5](https://developer.apple.com/app-store/review/guidelines/#1.4.5)       | Apps should not urge use "in a way that risks physical harm to themselves or others."                                                                                                                                        | Alerts are audible and glanceable, so drivers never need to read while moving. The beta description asks for a passenger to operate the phone.                                                                                                                                                                                           |
| [Section 5 intro](https://developer.apple.com/app-store/review/guidelines/#5) | "apps that solicit, promote, or encourage criminal or clearly reckless behavior will be rejected."                                                                                                                           | Knowing where public cameras are and choosing a route are lawful. Copy is about privacy and awareness, never about avoiding enforcement.                                                                                                                                                                                                 |
| [1.7](https://developer.apple.com/app-store/review/guidelines/#1.7)           | Apps for reporting alleged criminal activity must involve local law enforcement.                                                                                                                                             | Not applicable: no reporting of people or crimes. "Report a camera" sends an anonymous note about a fixed camera's presence to OpenStreetMap.                                                                                                                                                                                            |
| [2.1(a)](https://developer.apple.com/app-store/review/guidelines/#2.1)        | Include demo account info "if your app includes a login".                                                                                                                                                                    | No login exists. Notes say so.                                                                                                                                                                                                                                                                                                           |
| [2.3.7](https://developer.apple.com/app-store/review/guidelines/#2.3.7)       | No "trademarked terms, popular app names, pricing information, or other irrelevant phrases" in metadata. Subtitles must not "reference other apps, or make unverifiable product claims".                                     | Name, subtitle and keywords contain no trademarks, app names or prices (`store/app-store.md`). App Store Connect's keyword help adds: "Names of other apps or companies aren't allowed."                                                                                                                                                 |
| [2.5.4](https://developer.apple.com/app-store/review/guidelines/#2.5.4)       | "Multitasking apps may only use background services for their intended purposes: VoIP, audio playback, location, ..."                                                                                                        | The only background modes are `location` and `audio`. Background location only during a user-started trip (navigation or Drive mode). Background audio only for the alert chime and spoken guidance during that trip.                                                                                                                    |
| [5.1.1](https://developer.apple.com/app-store/review/guidelines/#5.1.1)       | Get consent for data collection; purpose strings must "clearly and completely describe your use of the data". 5.1.1(v): "If your app doesn't include significant account-based features, let people use it without a login." | No accounts. The location purpose string explains alerts and guidance and says location never leaves the phone for alerts.                                                                                                                                                                                                               |
| [5.1.5](https://developer.apple.com/app-store/review/guidelines/#5.1.5)       | "Use Location Services in your app only when it is directly relevant to the features and services provided by the app."                                                                                                      | Location drives the map, alerts and navigation, which is the app's core function.                                                                                                                                                                                                                                                        |
| [5.2.1](https://developer.apple.com/app-store/review/guidelines/#5.2.1)       | "Don't use protected third-party material such as trademarks ... without permission."                                                                                                                                        | No third-party marks in the name, icon or metadata. Brand names appear only as data in a camera's detail (the OpenStreetMap `brand` or `operator` tag).                                                                                                                                                                                  |
| [5.2.2](https://developer.apple.com/app-store/review/guidelines/#5.2.2)       | If an app uses or displays a third-party service's content, "ensure that you are specifically permitted to do so under the service's terms of use."                                                                          | OpenStreetMap data under ODbL with attribution on the map and About screen. OpenFreeMap tiles are free to use with attribution. Routing and search use Geoapify, whose free plan allows commercial use and a server-side relay, with the required "Powered by Geoapify" credit beside routes and search results and on the About screen. |
| [3.1.1](https://developer.apple.com/app-store/review/guidelines/#3.1.1)       | Tips inside apps must use in-app purchase.                                                                                                                                                                                   | There is no tip, donation or purchase prompt in the app. Donations are mentioned only on the website and in the README.                                                                                                                                                                                                                  |

### Google Play policies

| Policy                                                                                              | What it says                                                                                                           | How Sightroute complies                                                                                                                       |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Illegal Activities](https://support.google.com/googleplay/android-developer/answer/9878877)        | "We don't allow apps that facilitate or promote illegal activities."                                                   | The app shows public, openly licensed map data about fixed infrastructure and plans lawful routes. No enforcement-evasion framing anywhere.   |
| [Metadata](https://support.google.com/googleplay/android-developer/answer/9898842)                  | Title of 30 characters or fewer; no keyword stuffing, ranking claims, emoji or others' brand names without permission. | See `store/google-play.md`.                                                                                                                   |
| [Foreground service types](https://support.google.com/googleplay/android-developer/answer/13392821) | Declare each foreground service type with a description, impact and a video. Location use case "Navigation".           | Declared as Navigation, with a video of the user starting navigation.                                                                         |
| [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469)              | Declare data transmitted off the device, including data processed ephemerally.                                         | See `store/data-safety.md`.                                                                                                                   |
| Background location                                                                                 | Apps that request `ACCESS_BACKGROUND_LOCATION` need a separate declaration.                                            | Not requested: the permission is blocked in `app.config.ts`. A foreground service with a visible notification is used instead.                |
| Sensitive permissions                                                                               | Don't request permissions the app doesn't need.                                                                        | Microphone (`RECORD_AUDIO`), overlay (`SYSTEM_ALERT_WINDOW`), external storage and the media-playback service are blocked in `app.config.ts`. |

### Wording rules for every store surface

In marketing copy (store listings, screenshots, website, app UI), never write "evade", "beat",
"avoid police", "avoid tickets", "speed trap", "checkpoint" or "radar detector". Write "see",
"know", "heads-up", "awareness", "privacy" and "Privacy route". Describe cameras as "mapped" or
"known", never "all". The review notes above are the one place that names checkpoints and speed
traps, and only to say the app does not show them.
