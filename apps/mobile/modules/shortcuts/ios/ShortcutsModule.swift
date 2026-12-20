import ExpoModulesCore
import Foundation

/// The JavaScript side of Siri and Shortcuts: `consumePendingLink` and the `onLink` event. What
/// a link does is decided in TypeScript (`src/shortcuts`).
public final class ShortcutsModule: Module {
  private var linkObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("SightrouteShortcuts")

    Events("onLink")

    OnCreate { [weak self] in
      self?.linkObserver = NotificationCenter.default.addObserver(
        forName: ShortcutLinks.didReceive,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        // No payload: JavaScript reads the link with `consumePendingLink`, so it is taken once
        // whether or not anything was listening.
        self?.sendEvent("onLink", [:])
      }
    }

    OnDestroy { [weak self] in
      if let observer = self?.linkObserver {
        NotificationCenter.default.removeObserver(observer)
      }
      self?.linkObserver = nil
    }

    Function("consumePendingLink") { () -> String? in
      ShortcutLinks.take()
    }
  }
}
