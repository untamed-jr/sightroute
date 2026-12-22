import ExpoModulesCore

private let eventNames = [
  "onConnect",
  "onDisconnect",
  "onLayout",
  "onAppearance",
  "onBarButton",
  "onMapButton",
  "onPanning",
  "onPan",
  "onSearchText",
  "onSearchSelect",
  "onSearchSubmit",
  "onListSelect",
  "onRouteChoiceSelected",
  "onTripStart",
  "onNavigationCancelled",
  "onNavigationAlertDismissed",
  "onAlertAction",
  "onFrame",
]

/// The JavaScript side of CarPlay: every function is one command for `CarPlayCoordinator`, and
/// every action the driver takes comes back as an event.
public final class CarPlayModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SightrouteCarPlay")

    Events(eventNames)

    OnCreate { [weak self] in
      // Weak, so a module left over from a reload can't keep sending.
      DispatchQueue.main.async { [weak self] in
        guard let module = self else { return }
        CarPlayCoordinator.shared.eventSink = { [weak module] name, body in
          module?.sendEvent(name, body)
        }
      }
    }

    // Connection state is kept natively, so JavaScript that starts after CarPlay connected (a
    // launch from the car) still finds out.
    AsyncFunction("getState") { () -> [String: Any] in
      CarPlayCoordinator.shared.state
    }
    .runOnQueue(.main)

    AsyncFunction("configureMap") { (config: [String: Any]) in
      CarPlayCoordinator.shared.configureMap(config)
    }
    .runOnQueue(.main)

    AsyncFunction("setPanning") { (enabled: Bool) in
      CarPlayCoordinator.shared.setPanning(enabled)
    }
    .runOnQueue(.main)

    AsyncFunction("setGuidanceColor") { (hex: String) in
      CarPlayCoordinator.shared.setGuidanceColor(hex)
    }
    .runOnQueue(.main)

    AsyncFunction("setFrameClock") { (enabled: Bool) in
      CarPlayCoordinator.shared.setFrameClock(enabled)
    }
    .runOnQueue(.main)

    AsyncFunction("showSearch") {
      CarPlayCoordinator.shared.showSearch()
    }
    .runOnQueue(.main)

    AsyncFunction("setSearchResults") { (requestId: Int, items: [[String: Any]]) in
      CarPlayCoordinator.shared.setSearchResults(requestId: requestId, items: items)
    }
    .runOnQueue(.main)

    AsyncFunction("showList") { (config: [String: Any]) in
      CarPlayCoordinator.shared.showList(config)
    }
    .runOnQueue(.main)

    AsyncFunction("popToRoot") {
      CarPlayCoordinator.shared.popToRoot()
    }
    .runOnQueue(.main)

    AsyncFunction("showTripPreviews") { (config: [String: Any]) in
      CarPlayCoordinator.shared.showTripPreviews(config)
    }
    .runOnQueue(.main)

    AsyncFunction("hideTripPreviews") {
      CarPlayCoordinator.shared.hideTripPreviews()
    }
    .runOnQueue(.main)

    AsyncFunction("startNavigation") { (config: [String: Any]) in
      CarPlayCoordinator.shared.startNavigation(config)
    }
    .runOnQueue(.main)

    AsyncFunction("updateGuidance") { (config: [String: Any]) in
      CarPlayCoordinator.shared.updateGuidance(config)
    }
    .runOnQueue(.main)

    AsyncFunction("pauseNavigation") { (reason: String, description: String?) in
      CarPlayCoordinator.shared.pauseNavigation(reason: reason, description: description)
    }
    .runOnQueue(.main)

    AsyncFunction("finishNavigation") { (arrived: Bool) in
      CarPlayCoordinator.shared.finishNavigation(arrived: arrived)
    }
    .runOnQueue(.main)

    AsyncFunction("presentNavigationAlert") { (config: [String: Any]) in
      CarPlayCoordinator.shared.presentNavigationAlert(config)
    }
    .runOnQueue(.main)

    AsyncFunction("dismissNavigationAlert") {
      CarPlayCoordinator.shared.dismissNavigationAlert()
    }
    .runOnQueue(.main)

    AsyncFunction("presentAlert") { (config: [String: Any]) in
      CarPlayCoordinator.shared.presentAlert(config)
    }
    .runOnQueue(.main)

    AsyncFunction("dismissAlert") {
      CarPlayCoordinator.shared.dismissAlert()
    }
    .runOnQueue(.main)
  }
}
