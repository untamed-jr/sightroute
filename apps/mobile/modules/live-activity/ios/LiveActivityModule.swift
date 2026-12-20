import ActivityKit
import ExpoModulesCore
import UIKit

/// The activity's static text, from JavaScript.
struct TripAttributesRecord: Record {
  @Field var arrivalLabel: String = ""
  @Field var staleText: String = ""

  var attributes: SightrouteTripAttributes {
    SightrouteTripAttributes(arrivalLabel: arrivalLabel, staleText: staleText)
  }
}

/// The activity's content, from JavaScript. Mirrors `SightrouteTripAttributes.ContentState`.
struct TripStateRecord: Record {
  @Field var symbol: String = "location.fill"
  @Field var instruction: String = ""
  @Field var distance: String?
  /// Seconds since 1970.
  @Field var arrivalEpochSeconds: Double?
  @Field var remaining: String?
  @Field var cameraSymbol: String?
  @Field var cameraText: String?
  @Field var cameraDistance: String?

  var state: SightrouteTripAttributes.ContentState {
    SightrouteTripAttributes.ContentState(
      symbol: symbol,
      instruction: instruction,
      distance: distance,
      arrival: arrivalEpochSeconds.map { Date(timeIntervalSince1970: $0) },
      remaining: remaining,
      cameraSymbol: cameraSymbol,
      cameraText: cameraText,
      cameraDistance: cameraDistance
    )
  }
}

/// The JavaScript side of the trip's Live Activity: `start`, `update` and `end`. What to show
/// and when to send it is decided in TypeScript (`src/liveActivity`).
public final class LiveActivityModule: Module {
  private var terminationObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("SightrouteLiveActivity")

    OnCreate { [weak self] in
      // A trip keeps the app running in the background, so swiping it away does reach
      // `applicationWillTerminate`. End the activity there: after that nothing could update it.
      self?.terminationObserver = NotificationCenter.default.addObserver(
        forName: UIApplication.willTerminateNotification,
        object: nil,
        queue: .main
      ) { _ in
        TripActivities.endAllBeforeExit(timeout: 2)
      }
    }

    OnDestroy { [weak self] in
      if let observer = self?.terminationObserver {
        NotificationCenter.default.removeObserver(observer)
      }
      self?.terminationObserver = nil
    }

    Function("isSupported") { () -> Bool in
      TripActivities.isSupported
    }

    Function("isEnabled") { () -> Bool in
      TripActivities.isEnabled
    }

    AsyncFunction("start") {
      (text: TripAttributesRecord, state: TripStateRecord, staleAfter: Double) -> Bool in
      await TripActivities.shared.start(
        attributes: text.attributes,
        state: state.state,
        staleDate: Date(timeIntervalSinceNow: staleAfter)
      )
    }

    AsyncFunction("update") { (state: TripStateRecord, staleAfterSeconds: Double) in
      await TripActivities.shared.update(
        state: state.state,
        staleDate: Date(timeIntervalSinceNow: staleAfterSeconds)
      )
    }

    // `dismissAfterSeconds` of 0 removes the activity at once; more keeps `state` on the Lock
    // Screen for that long (the "arrived" card).
    AsyncFunction("end") { (state: TripStateRecord?, dismissAfterSeconds: Double) in
      let policy: ActivityUIDismissalPolicy =
        dismissAfterSeconds > 0
        ? .after(Date(timeIntervalSinceNow: dismissAfterSeconds))
        : .immediate
      await TripActivities.shared.endAll(state: state?.state, dismissalPolicy: policy)
    }
  }
}
