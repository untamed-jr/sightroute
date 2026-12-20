# live-activity

Local Expo module (iOS only) for the trip's Live Activity: the next maneuver, the arrival time and
a camera warning on the Lock Screen and in the Dynamic Island. It holds no app logic: JavaScript
decides what to show and when to send it (`src/liveActivity`), and this module passes it to
ActivityKit. See [docs/live-activity.md](../../../../docs/live-activity.md) for the whole picture.

```ts
import { LiveActivityModule } from '../../modules/live-activity';

LiveActivityModule?.isSupported(); // false unless the build has the widget extension
await LiveActivityModule?.start(text, state, 180);
await LiveActivityModule?.update(state, 180);
await LiveActivityModule?.end(null, 0);
```

`LiveActivityModule` is `null` on Android, in Jest and Expo Go.

- `ios/` is the pod `SightrouteLiveActivity`, found by Expo autolinking. It is always compiled in
  and does nothing unless the build declares `NSSupportsLiveActivities`.
- `targets/LiveActivity/` is the widget extension (SwiftUI). It is not part of the pod:
  `plugins/withExtensionTargets.cjs` adds it to the Xcode project as its own target when the build
  has `SIGHTROUTE_LIVE_ACTIVITY=1` and not `SIGHTROUTE_WIDGETS=1`. Its entry point is
  `LiveActivityBundle.swift`.
- A build with the widgets has one extension, `modules/widgets/targets/Widgets`, which draws the
  Live Activity too. So `TripLiveActivity.swift` is in both targets, and must be identical.
- `SightrouteTripAttributes.swift` is in `ios/` and in both targets and must be identical in all
  three: ActivityKit matches the app's activity to the extension's view by that type. Tests check
  both files.

All the Swift is linted with the repository's `.swift-format` in CI.
