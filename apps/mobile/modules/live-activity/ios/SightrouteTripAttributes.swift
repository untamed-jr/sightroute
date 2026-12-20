import ActivityKit
import Foundation

/// What the trip's Live Activity shows. The app fills it in; the widget extension draws it.
///
/// ActivityKit matches the two by this type's name and its Codable shape, so the same file is
/// compiled into each: `modules/live-activity/ios` (the app's pod),
/// `modules/live-activity/targets/LiveActivity` (the extension of a build with only the Live
/// Activity) and `modules/widgets/targets/Widgets` (the extension of a build with the widgets,
/// which draws the Live Activity too). The copies must stay identical;
/// `tests/liveActivityPlugin.test.ts` and `tests/widgetsPlugin.test.ts` check it.
struct SightrouteTripAttributes: ActivityAttributes {
  /// Everything that changes during the trip. All text is ready to show: the app has already
  /// applied the driver's units and language.
  struct ContentState: Codable, Hashable {
    /// SF Symbol for the next maneuver, or for the trip's state when there is none.
    var symbol: String
    /// The next maneuver ("Turn right onto Main Street"), or the state ("Rerouting…").
    var instruction: String
    /// Distance to the next maneuver ("0.3 mi").
    var distance: String?
    /// When the driver arrives.
    var arrival: Date?
    /// Driving time left ("12 min").
    var remaining: String?
    /// SF Symbol for the camera being warned about. Nil when there is no warning.
    var cameraSymbol: String?
    /// The warning ("Plate reader in 0.3 mi").
    var cameraText: String?
    /// The warning's distance alone ("0.3 mi"), for the Dynamic Island's compact view.
    var cameraDistance: String?
  }

  /// Caption over the arrival time ("Arrival").
  var arrivalLabel: String
  /// Shown when the app has stopped updating the activity ("Open Sightroute to continue").
  var staleText: String
}
