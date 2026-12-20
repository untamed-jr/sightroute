import SwiftUI
import WidgetKit

/// The app's one widget extension in a build with the widgets: the "cameras near you" widget,
/// in four sizes, and the trip's Live Activity.
///
/// The Live Activity is listed here because an app's widget extensions are generated one per
/// build (see `plugins/withExtensionTargets.cjs`): with the widgets on, this extension takes
/// the place of `modules/live-activity/targets/LiveActivity`. It only ever draws an activity
/// in a build that also has `SIGHTROUTE_LIVE_ACTIVITY=1`; otherwise the app never starts one.
@main
struct SightrouteWidgetsBundle: WidgetBundle {
  var body: some Widget {
    NearbyWidget()
    TripLiveActivity()
  }
}
