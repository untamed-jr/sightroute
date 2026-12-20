# widgets

The "Cameras near you" widget (iOS only): small and medium on the Home Screen, circular and
rectangular on the Lock Screen. See
[docs/shortcuts-and-widgets.md](../../../../docs/shortcuts-and-widgets.md) for the whole picture.

```ts
import { WidgetsModule } from '../../modules/widgets';

WidgetsModule?.isSupported(); // false unless the build has the App Group
WidgetsModule?.writeSnapshot(snapshot); // and asks iOS to redraw the widgets
```

`WidgetsModule` is `null` on Android, in Jest and Expo Go. Only `src/widgets/sync.ts` calls it.

- `ios/` is the pod `SightrouteWidgets`, found by Expo autolinking. It is always compiled in and
  does nothing unless Info.plist names an App Group (`SightrouteAppGroup`), which
  `plugins/withWidgets.cjs` adds when the build has `SIGHTROUTE_WIDGETS=1`.
- `targets/Widgets/` is the widget extension (SwiftUI). It is not part of the pod:
  `plugins/withExtensionTargets.cjs` adds it to the Xcode project as its own target. It also
  draws the trip's Live Activity, from copies of two files in `modules/live-activity` that must
  stay identical (a test checks).
- The snapshot is a count, a time, whether Home is set, and wording. It has **no coordinates**,
  and must not gain any: `src/widgets/snapshot.ts` and `tests/widgetsPlugin.test.ts` enforce it.

All the Swift is linted with the repository's `.swift-format` in CI.
