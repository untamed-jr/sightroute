# shortcuts

Siri and the Shortcuts app (iOS only): "Privacy route home with Sightroute", "Privacy route to
work with Sightroute", "Drive with Sightroute" and "Show cameras near me with Sightroute". See
[docs/shortcuts-and-widgets.md](../../../../docs/shortcuts-and-widgets.md) for the whole picture.

- `app-target/SightrouteAppShortcuts.swift` is the App Intents and their Siri phrases. iOS only
  finds App Shortcuts in the app's own target, so `plugins/withShortcuts.cjs` copies this file
  there when the build has `SIGHTROUTE_SHORTCUTS=1`. Without the flag the app has no intents.
- `ios/` is the pod `SightrouteShortcuts`, found by Expo autolinking. It is always compiled in
  and holds no intent: it only passes the link an intent leaves to JavaScript.

```ts
import { ShortcutsModule } from '../../modules/shortcuts';

ShortcutsModule?.consumePendingLink(); // 'sightroute://shortcut/privacy-home', once; else null
ShortcutsModule?.addListener('onLink', () => {}); // a link arrived while the app was running
```

`ShortcutsModule` is `null` on Android, in Jest and Expo Go. What a link does is decided in
TypeScript (`src/shortcuts`), not here.

All the Swift is linted with the repository's `.swift-format` in CI.
