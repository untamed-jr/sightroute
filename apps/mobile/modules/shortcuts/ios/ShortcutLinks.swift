import Foundation

/// The hand-off from an App Intent to JavaScript.
///
/// An intent with `openAppWhenRun` runs inside the app, but the app may have been started by the
/// intent, and then JavaScript is not listening for links yet. So an intent does not open a URL:
/// it leaves its link here, and JavaScript takes it when it is ready (`consumePendingLink`), or
/// at once if it is already running (the `onLink` event). Held in memory only: a link that was
/// never taken is gone when the app exits.
public enum ShortcutLinks {
  /// Posted on every `deliver`, so the module can tell JavaScript.
  public static let didReceive = Notification.Name("SightrouteShortcutLinkReceived")

  private static let lock = NSLock()
  private static var pending: String?

  /// Leaves `link` for JavaScript, replacing one not yet taken. Called by the App Intents in
  /// `app-target/SightrouteAppShortcuts.swift`.
  public static func deliver(_ link: String) {
    lock.lock()
    pending = link
    lock.unlock()
    NotificationCenter.default.post(name: didReceive, object: nil)
  }

  /// The link left by `deliver`, once.
  static func take() -> String? {
    lock.lock()
    defer { lock.unlock() }
    let link = pending
    pending = nil
    return link
  }
}
