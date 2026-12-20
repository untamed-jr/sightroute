import AppIntents
internal import SightrouteShortcuts

// Siri and the Shortcuts app: four actions that open Sightroute and do one thing.
//
// This file is copied into the app target by `plugins/withShortcuts.cjs` (only in builds made
// with `SIGHTROUTE_SHORTCUTS=1`): iOS finds App Shortcuts in the app's own target, not in a pod.
//
// WORDING. Every string the driver sees or says is in this file and nowhere else in Swift:
// each intent's `title`, and the `phrases` and `shortTitle` in `SightrouteAppShortcuts`. iOS
// reads them at build time, so they must be written out here as literals. The same English is
// listed for translators in `src/i18n/shortcuts.ts` (`native`), and a test fails if the two
// differ. Every phrase must contain `\(.applicationName)`.
//
// Each intent opens the app and leaves a link for JavaScript, which does the rest
// (`src/shortcuts`): the same links the widgets open.

/// "Privacy route home with Sightroute": the route preview to the saved Home, Privacy route on.
struct PrivacyRouteHomeIntent: AppIntent {
  static let title: LocalizedStringResource = "Privacy route home"
  static let openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    ShortcutLinks.deliver("sightroute://shortcut/privacy-home")
    return .result()
  }
}

/// "Privacy route to work with Sightroute": the route preview to the saved Work.
struct PrivacyRouteWorkIntent: AppIntent {
  static let title: LocalizedStringResource = "Privacy route to work"
  static let openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    ShortcutLinks.deliver("sightroute://shortcut/privacy-work")
    return .result()
  }
}

/// "Drive with Sightroute": camera alerts with no route.
struct DriveIntent: AppIntent {
  static let title: LocalizedStringResource = "Drive"
  static let openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    ShortcutLinks.deliver("sightroute://shortcut/drive")
    return .result()
  }
}

/// "Show cameras near me with Sightroute": the map, centered on the driver.
struct ShowCamerasNearbyIntent: AppIntent {
  static let title: LocalizedStringResource = "Show cameras near me"
  static let openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    ShortcutLinks.deliver("sightroute://shortcut/cameras-nearby")
    return .result()
  }
}

/// What Siri listens for, and what the Shortcuts app and Spotlight list, with no setup.
struct SightrouteAppShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: PrivacyRouteHomeIntent(),
      phrases: [
        "Privacy route home with \(.applicationName)",
        "Take a privacy route home with \(.applicationName)",
      ],
      shortTitle: "Privacy route home",
      systemImageName: "house.fill"
    )
    AppShortcut(
      intent: PrivacyRouteWorkIntent(),
      phrases: [
        "Privacy route to work with \(.applicationName)",
        "Take a privacy route to work with \(.applicationName)",
      ],
      shortTitle: "Privacy route to work",
      systemImageName: "briefcase.fill"
    )
    AppShortcut(
      intent: DriveIntent(),
      phrases: [
        "Drive with \(.applicationName)",
        "Start driving with \(.applicationName)",
      ],
      shortTitle: "Drive",
      systemImageName: "car.fill"
    )
    AppShortcut(
      intent: ShowCamerasNearbyIntent(),
      phrases: [
        "Show cameras near me with \(.applicationName)",
        "Show cameras nearby with \(.applicationName)",
      ],
      shortTitle: "Show cameras near me",
      systemImageName: "video.fill"
    )
  }
}
