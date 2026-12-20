import ActivityKit
import Foundation

/// Starts, updates and ends the trip's Live Activity. There is at most one.
///
/// Updates are local only: the activity is requested without a push type, so there is no push
/// token and nothing for a server to send to.
actor TripActivities {
  static let shared = TripActivities()

  private var current: Activity<SightrouteTripAttributes>?

  /// True when the build declares Live Activities (`NSSupportsLiveActivities`, added with the
  /// widget extension by the config plugin). Without it every request fails.
  nonisolated static var isSupported: Bool {
    Bundle.main.object(forInfoDictionaryKey: "NSSupportsLiveActivities") as? Bool == true
  }

  /// True when the build supports Live Activities and the driver has not turned them off for
  /// Sightroute in the Settings app.
  nonisolated static var isEnabled: Bool {
    isSupported && ActivityAuthorizationInfo().areActivitiesEnabled
  }

  /// Starts the activity, replacing any that is still showing (one left behind by a process
  /// that was killed, or the "arrived" card of the previous trip). Returns false when the
  /// system refuses, which it does when the app is not in the foreground.
  func start(
    attributes: SightrouteTripAttributes,
    state: SightrouteTripAttributes.ContentState,
    staleDate: Date
  ) async -> Bool {
    await endAll(state: nil, dismissalPolicy: .immediate)
    guard TripActivities.isEnabled else { return false }
    do {
      current = try Activity.request(
        attributes: attributes,
        content: ActivityContent(state: state, staleDate: staleDate),
        pushType: nil
      )
      return true
    } catch {
      return false
    }
  }

  func update(state: SightrouteTripAttributes.ContentState, staleDate: Date) async {
    guard let current else { return }
    await current.update(ActivityContent(state: state, staleDate: staleDate))
  }

  /// Ends every trip activity. `state`, when given, is what stays on the Lock Screen until the
  /// dismissal policy removes it.
  func endAll(
    state: SightrouteTripAttributes.ContentState?,
    dismissalPolicy: ActivityUIDismissalPolicy
  ) async {
    current = nil
    for activity in Activity<SightrouteTripAttributes>.activities {
      let content = state.map { ActivityContent(state: $0, staleDate: nil) }
      await activity.end(content, dismissalPolicy: dismissalPolicy)
    }
  }

  /// For `applicationWillTerminate`: removes the activity before the process exits, waiting at
  /// most `timeout` seconds. Blocks the calling thread.
  nonisolated static func endAllBeforeExit(timeout: TimeInterval) {
    let done = DispatchSemaphore(value: 0)
    Task.detached(priority: .userInitiated) {
      for activity in Activity<SightrouteTripAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
      done.signal()
    }
    _ = done.wait(timeout: .now() + timeout)
  }
}
