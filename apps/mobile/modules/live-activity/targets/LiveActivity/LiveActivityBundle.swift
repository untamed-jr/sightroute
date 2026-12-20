import SwiftUI
import WidgetKit

/// The widget extension holds one thing: the trip's Live Activity.
///
/// A build that also has the Home Screen and Lock Screen widgets does not use this target: its
/// one extension, `modules/widgets/targets/Widgets`, lists both.
@main
struct SightrouteLiveActivityBundle: WidgetBundle {
  var body: some Widget {
    TripLiveActivity()
  }
}
