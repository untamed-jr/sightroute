import ActivityKit
import SwiftUI
import WidgetKit

/// The trip on the Lock Screen and in the Dynamic Island: the next maneuver, the arrival time
/// and time left, and a camera warning while one is near. Drawn with system fonts, colours and
/// SF Symbols only.
///
/// This file is in two extensions and must be identical in both: `LiveActivity` (a build with
/// only the Live Activity) and `Widgets` (a build with the widgets, whose one extension draws
/// the Live Activity too). `tests/widgetsPlugin.test.ts` checks it.
struct TripLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: SightrouteTripAttributes.self) { context in
      TripLockScreenView(
        attributes: context.attributes,
        state: context.state,
        isStale: context.isStale
      )
    } dynamicIsland: { context in
      let state = context.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          ManeuverBadge(state: state)
        }
        DynamicIslandExpandedRegion(.trailing) {
          ArrivalColumn(attributes: context.attributes, state: state)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(state.instruction)
            .font(.subheadline.weight(.semibold))
            .lineLimit(2)
            .multilineTextAlignment(.center)
        }
        DynamicIslandExpandedRegion(.bottom) {
          if context.isStale {
            StaleLine(text: context.attributes.staleText)
          } else {
            CameraLine(state: state)
          }
        }
      } compactLeading: {
        Image(systemName: state.cameraSymbol ?? state.symbol)
          .foregroundStyle(state.cameraSymbol == nil ? Color.teal : Color.orange)
      } compactTrailing: {
        Text(state.cameraDistance ?? state.distance ?? state.remaining ?? "")
          .font(.caption.weight(.semibold))
          .monospacedDigit()
          .foregroundStyle(state.cameraSymbol == nil ? Color.primary : Color.orange)
      } minimal: {
        Image(systemName: state.cameraSymbol ?? state.symbol)
          .foregroundStyle(state.cameraSymbol == nil ? Color.teal : Color.orange)
      }
      .keylineTint(state.cameraSymbol == nil ? Color.teal : Color.orange)
    }
  }
}

/// The Lock Screen card (also the banner on phones without a Dynamic Island).
struct TripLockScreenView: View {
  let attributes: SightrouteTripAttributes
  let state: SightrouteTripAttributes.ContentState
  let isStale: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .center, spacing: 12) {
        ManeuverBadge(state: state)
        Text(state.instruction)
          .font(.headline)
          .lineLimit(2)
          .frame(maxWidth: .infinity, alignment: .leading)
        ArrivalColumn(attributes: attributes, state: state)
      }
      if isStale {
        StaleLine(text: attributes.staleText)
      } else {
        CameraLine(state: state)
      }
    }
    .padding(16)
    .opacity(isStale ? 0.6 : 1)
  }
}

/// The maneuver arrow over the distance to it.
struct ManeuverBadge: View {
  let state: SightrouteTripAttributes.ContentState

  var body: some View {
    VStack(spacing: 2) {
      Image(systemName: state.symbol)
        .font(.title2.weight(.bold))
        .foregroundStyle(Color.teal)
      if let distance = state.distance {
        Text(distance)
          .font(.caption.weight(.semibold))
          .monospacedDigit()
          .lineLimit(1)
      }
    }
    .accessibilityElement(children: .combine)
  }
}

/// The arrival time over the driving time left.
struct ArrivalColumn: View {
  let attributes: SightrouteTripAttributes
  let state: SightrouteTripAttributes.ContentState

  var body: some View {
    VStack(alignment: .trailing, spacing: 2) {
      if let arrival = state.arrival {
        Text(attributes.arrivalLabel)
          .font(.caption2)
          .foregroundStyle(.secondary)
        Text(arrival, style: .time)
          .font(.subheadline.weight(.semibold))
          .monospacedDigit()
          .lineLimit(1)
      }
      if let remaining = state.remaining {
        Text(remaining)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
    }
  }
}

/// "Plate reader in 0.3 mi", shown only while a camera is being warned about.
struct CameraLine: View {
  let state: SightrouteTripAttributes.ContentState

  var body: some View {
    if let text = state.cameraText {
      Label(text, systemImage: state.cameraSymbol ?? "video.fill")
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Color.orange)
        .lineLimit(1)
    }
  }
}

/// Shown once the stale date has passed: the app is no longer updating the trip.
struct StaleLine: View {
  let text: String

  var body: some View {
    Label(text, systemImage: "pause.circle")
      .font(.subheadline)
      .foregroundStyle(.secondary)
      .lineLimit(1)
  }
}
