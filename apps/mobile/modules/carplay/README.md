# carplay

Local Expo module (iOS only) that puts CarPlay's navigation templates in JavaScript's hands. It
holds no app logic: `ios/CarPlayCoordinator.swift` builds templates from plain dictionaries and
reports what the driver does as events, and `src/carplay/controller.ts` in the app decides
everything. See [docs/carplay.md](../../../../docs/carplay.md) for the whole picture.

```ts
import { CarPlayModule, CARPLAY_SURFACE } from '../../modules/carplay';

CarPlayModule?.getState(); // { connected, colorScheme, size, safeArea, clearArea? }
CarPlayModule?.addListener('onBarButton', ({ id }) => {});
```

`CarPlayModule` is `null` on Android, in Jest and Expo Go. Commands and events are typed in
`src/CarPlay.types.ts`; every command does nothing while no car is connected.

- `ios/` is the pod `SightrouteCarPlay`, found by Expo autolinking like `modules/fold-posture`.
- `app-target/CarPlaySceneDelegate.swift` is not part of the pod. `plugins/withCarPlay.cjs` copies
  it into the app target when the build has `SIGHTROUTE_CARPLAY=1`, because it needs the app
  delegate's React Native factory to start the CarPlay surface (`CARPLAY_SURFACE`).

Both Swift folders are linted with the repository's `.swift-format` in CI.
