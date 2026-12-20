import ExpoModulesCore
import Foundation
import WidgetKit

/// The widgets' snapshot, from JavaScript. Mirrors `WidgetSnapshot` in `src/Widgets.types.ts`:
/// a count, a time, a yes/no and ready-made wording. There is no field a position, a place name
/// or an address could arrive in, and nothing else is ever stored.
struct WidgetSnapshotRecord: Record {
  @Field var cameraCount: Int?
  /// Seconds since 1970.
  @Field var updatedAtEpochSeconds: Double = 0
  @Field var homeSet: Bool = false
  @Field var countCaption: String = ""
  @Field var noCountText: String = ""
  @Field var routeHomeLabel: String = ""
  @Field var driveLabel: String = ""

  /// As stored: property-list values under the field names above.
  var stored: [String: Any] {
    var values: [String: Any] = [
      "updatedAtEpochSeconds": updatedAtEpochSeconds,
      "homeSet": homeSet,
      "countCaption": countCaption,
      "noCountText": noCountText,
      "routeHomeLabel": routeHomeLabel,
      "driveLabel": driveLabel,
    ]
    if let cameraCount {
      values["cameraCount"] = cameraCount
    }
    return values
  }
}

/// Where the snapshot lives: one dictionary in the App Group's shared `UserDefaults`.
enum WidgetSnapshotStore {
  /// The Info.plist key that names the App Group. `plugins/withWidgets.cjs` adds it, with the
  /// App Group entitlement, only in builds made with `SIGHTROUTE_WIDGETS=1`.
  static let groupInfoKey = "SightrouteAppGroup"
  static let snapshotKey = "snapshot"

  /// The shared defaults, or nil in a build without the App Group.
  static var defaults: UserDefaults? {
    guard
      let group = Bundle.main.object(forInfoDictionaryKey: groupInfoKey) as? String,
      FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil
    else {
      return nil
    }
    return UserDefaults(suiteName: group)
  }
}

/// The JavaScript side of the widgets: `writeSnapshot`. What goes into a snapshot and when it
/// is written is decided in TypeScript (`src/widgets`).
public final class WidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SightrouteWidgets")

    Function("isSupported") { () -> Bool in
      WidgetSnapshotStore.defaults != nil
    }

    Function("writeSnapshot") { (snapshot: WidgetSnapshotRecord) -> Bool in
      guard let defaults = WidgetSnapshotStore.defaults else {
        return false
      }
      defaults.set(snapshot.stored, forKey: WidgetSnapshotStore.snapshotKey)
      WidgetCenter.shared.reloadAllTimelines()
      return true
    }
  }
}
