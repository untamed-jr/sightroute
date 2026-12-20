import SwiftUI
import WidgetKit

/// WORDING. The only strings in this extension. The app sends the widget its text with each
/// snapshot, in the driver's language and units; these are what is left: the widget gallery's
/// name and description, which iOS reads from the extension, and what to show before the app
/// has written a snapshot. The same English is listed for translators in `src/i18n/widgets.ts`
/// (`native`), and a test fails if the two differ.
enum WidgetStrings {
  static let galleryName = "Cameras near you"
  static let galleryDescription =
    "Cameras within a mile when Sightroute was last open. One tap to Drive or Privacy route home."
  static let countCaption = "cameras within 1 mile"
  static let noCount = "Open Sightroute to count cameras near you"
  static let routeHome = "Privacy route home"
  static let drive = "Drive"
}

/// The links a tap opens. JavaScript handles them (`src/shortcuts/links.ts`).
enum WidgetLinks {
  static let privacyHome = URL(string: "sightroute://shortcut/privacy-home")
  static let drive = URL(string: "sightroute://drive")
}

/// What the app last wrote to the App Group (`modules/widgets/ios/WidgetsModule.swift`): a
/// count, a time, whether Home is set, and wording. No position and no place.
struct NearbySnapshot {
  var cameraCount: Int?
  var updatedAt: Date?
  var homeSet = false
  var countCaption = WidgetStrings.countCaption
  var noCountText = WidgetStrings.noCount
  var routeHomeLabel = WidgetStrings.routeHome
  var driveLabel = WidgetStrings.drive

  /// Shown in the widget gallery and while a widget is loading.
  static let sample = NearbySnapshot(cameraCount: 12, homeSet: true)

  static func load() -> NearbySnapshot {
    var snapshot = NearbySnapshot()
    guard
      let group = Bundle.main.object(forInfoDictionaryKey: "SightrouteAppGroup") as? String,
      let stored = UserDefaults(suiteName: group)?.dictionary(forKey: "snapshot")
    else {
      return snapshot
    }
    snapshot.cameraCount = stored["cameraCount"] as? Int
    if let seconds = stored["updatedAtEpochSeconds"] as? Double, seconds > 0 {
      snapshot.updatedAt = Date(timeIntervalSince1970: seconds)
    }
    snapshot.homeSet = stored["homeSet"] as? Bool ?? false
    snapshot.countCaption = text(stored["countCaption"], or: snapshot.countCaption)
    snapshot.noCountText = text(stored["noCountText"], or: snapshot.noCountText)
    snapshot.routeHomeLabel = text(stored["routeHomeLabel"], or: snapshot.routeHomeLabel)
    snapshot.driveLabel = text(stored["driveLabel"], or: snapshot.driveLabel)
    return snapshot
  }

  private static func text(_ value: Any?, or fallback: String) -> String {
    guard let value = value as? String, !value.isEmpty else {
      return fallback
    }
    return value
  }
}

struct NearbyEntry: TimelineEntry {
  let date: Date
  let snapshot: NearbySnapshot
}

/// One entry, redrawn when the app writes a new snapshot (it reloads the timelines itself).
struct NearbyProvider: TimelineProvider {
  func placeholder(in context: Context) -> NearbyEntry {
    NearbyEntry(date: Date(), snapshot: .sample)
  }

  func getSnapshot(in context: Context, completion: @escaping (NearbyEntry) -> Void) {
    let snapshot = context.isPreview ? NearbySnapshot.sample : NearbySnapshot.load()
    completion(NearbyEntry(date: Date(), snapshot: snapshot))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NearbyEntry>) -> Void) {
    let entry = NearbyEntry(date: Date(), snapshot: .load())
    completion(Timeline(entries: [entry], policy: .never))
  }
}

/// Cameras near the last known position: small and medium on the Home Screen, circular and
/// rectangular on the Lock Screen. Drawn with system fonts, colours and SF Symbols only.
struct NearbyWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SightrouteNearby", provider: NearbyProvider()) { entry in
      NearbyWidgetView(snapshot: entry.snapshot)
    }
    .configurationDisplayName(WidgetStrings.galleryName)
    .description(WidgetStrings.galleryDescription)
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
  }
}

struct NearbyWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let snapshot: NearbySnapshot

  var body: some View {
    switch family {
    case .accessoryCircular:
      CircularNearby(snapshot: snapshot)
        .widgetURL(WidgetLinks.drive)
        .lockScreenSurface()
    case .accessoryRectangular:
      RectangularNearby(snapshot: snapshot)
        .widgetURL(WidgetLinks.drive)
        .lockScreenSurface()
    case .systemMedium:
      MediumNearby(snapshot: snapshot)
        .homeScreenSurface()
    default:
      // iOS gives a small widget one tap target: the route home once Home is set, else Drive.
      SmallNearby(snapshot: snapshot)
        .widgetURL(snapshot.homeSet ? WidgetLinks.privacyHome : WidgetLinks.drive)
        .homeScreenSurface()
    }
  }
}

/// Small: the count, and the one thing a tap does.
struct SmallNearby: View {
  let snapshot: NearbySnapshot

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      CountBlock(snapshot: snapshot)
      Spacer(minLength: 0)
      Label(
        snapshot.homeSet ? snapshot.routeHomeLabel : snapshot.driveLabel,
        systemImage: snapshot.homeSet ? "house.fill" : "car.fill"
      )
      .font(.caption.weight(.semibold))
      .foregroundStyle(Color.teal)
      .lineLimit(1)
      .minimumScaleFactor(0.7)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }
}

/// Medium: the count on the left, the two links on the right.
struct MediumNearby: View {
  let snapshot: NearbySnapshot

  var body: some View {
    HStack(alignment: .center, spacing: 12) {
      VStack(alignment: .leading, spacing: 4) {
        CountBlock(snapshot: snapshot)
        if snapshot.cameraCount != nil, let updatedAt = snapshot.updatedAt {
          Label {
            Text(updatedAt, style: .relative)
          } icon: {
            Image(systemName: "clock")
          }
          .font(.caption2)
          .foregroundStyle(.secondary)
          .lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      VStack(spacing: 8) {
        ActionLink(
          title: snapshot.routeHomeLabel,
          symbol: "house.fill",
          link: WidgetLinks.privacyHome
        )
        ActionLink(title: snapshot.driveLabel, symbol: "car.fill", link: WidgetLinks.drive)
      }
      .frame(maxWidth: .infinity)
    }
  }
}

/// The count over its caption, or a line saying how to get one.
struct CountBlock: View {
  let snapshot: NearbySnapshot

  var body: some View {
    if let count = snapshot.cameraCount {
      VStack(alignment: .leading, spacing: 2) {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Image(systemName: "video.fill")
            .font(.subheadline)
            .foregroundStyle(Color.teal)
          Text(count, format: .number)
            .font(.system(.largeTitle, design: .rounded).weight(.bold))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.6)
        }
        Text(snapshot.countCaption)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(2)
      }
      .accessibilityElement(children: .combine)
    } else {
      Label(snapshot.noCountText, systemImage: "video.fill")
        .font(.footnote)
        .foregroundStyle(.secondary)
        .lineLimit(4)
    }
  }
}

/// One of the medium widget's two links, drawn as a button.
struct ActionLink: View {
  let title: String
  let symbol: String
  let link: URL?

  var body: some View {
    if let link {
      Link(destination: link) {
        label
      }
    } else {
      label
    }
  }

  private var label: some View {
    Label(title, systemImage: symbol)
      .font(.footnote.weight(.semibold))
      .foregroundStyle(Color.teal)
      .lineLimit(1)
      .minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.vertical, 9)
      .padding(.horizontal, 10)
      .background(Color.teal.opacity(0.15), in: RoundedRectangle(cornerRadius: 10))
  }
}

/// Lock Screen, circular: a camera symbol over the count.
struct CircularNearby: View {
  let snapshot: NearbySnapshot

  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      VStack(spacing: 0) {
        Image(systemName: "video.fill")
          .font(.caption2)
        Text(snapshot.cameraCount.map { "\($0)" } ?? "–")
          .font(.headline)
          .monospacedDigit()
          .lineLimit(1)
          .minimumScaleFactor(0.6)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spokenCount(snapshot))
  }
}

/// Lock Screen, rectangular: the count, its caption, and what a tap does.
struct RectangularNearby: View {
  let snapshot: NearbySnapshot

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if let count = snapshot.cameraCount {
        Label {
          Text(count, format: .number)
        } icon: {
          Image(systemName: "video.fill")
        }
        .font(.headline)
        Text(snapshot.countCaption)
          .font(.caption)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      } else {
        Text(snapshot.noCountText)
          .font(.caption)
          .lineLimit(2)
      }
      Label(snapshot.driveLabel, systemImage: "car.fill")
        .font(.caption2)
        .lineLimit(1)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// "12 cameras within 1 mile", for VoiceOver.
private func spokenCount(_ snapshot: NearbySnapshot) -> String {
  guard let count = snapshot.cameraCount else {
    return snapshot.noCountText
  }
  return "\(count) \(snapshot.countCaption)"
}

extension View {
  /// A Home Screen widget's background. iOS 17 draws the background and the margins itself and
  /// has to be told what the background is; iOS 16 leaves both to the view.
  @ViewBuilder
  func homeScreenSurface() -> some View {
    if #available(iOS 17.0, *) {
      containerBackground(for: .widget) {
        Color(uiColor: .systemBackground)
      }
    } else {
      padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(uiColor: .systemBackground))
    }
  }

  /// A Lock Screen widget has no background of its own; iOS 17 still has to be told so.
  @ViewBuilder
  func lockScreenSurface() -> some View {
    if #available(iOS 17.0, *) {
      containerBackground(for: .widget) {
        Color.clear
      }
    } else {
      self
    }
  }
}
