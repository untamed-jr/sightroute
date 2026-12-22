import CarPlay
import MapKit
import UIKit

/// Owns everything shown on the car's display: the map window, the template stack, trip previews,
/// the navigation session and alerts.
///
/// It draws nothing itself. The window holds one view (the map, a React Native surface) and
/// everything else is a CarPlay template, as Apple's navigation entitlement requires.
///
/// JavaScript decides what to show. Each method here is one command from it, with plain
/// dictionaries as arguments, and each user action goes back as an event through `eventSink`.
/// Main thread only.
public final class CarPlayCoordinator: NSObject {
  public static let shared = CarPlayCoordinator()

  /// The name the map surface is registered under in JavaScript (`AppRegistry`).
  public static let surfaceModuleName = "SightrouteCarPlay"

  /// Set by the Expo module. Events sent while it is nil are dropped; JavaScript reads `state`
  /// when it starts, so it never depends on having heard `onConnect`.
  var eventSink: ((String, [String: Any]) -> Void)?

  private var interfaceController: CPInterfaceController?
  private var window: CPWindow?
  /// Kept after CarPlay disconnects, so the surface (and a trip it hosts) lives on and the next
  /// connection shows the same map.
  private var rootView: UIView?
  private var mapTemplate: CPMapTemplate?
  private var mapConfig: [String: Any] = [:]

  private var colorScheme = "dark"
  private var safeArea: [String: Any] = ["top": 0.0, "left": 0.0, "bottom": 0.0, "right": 0.0]
  private var mapSize: [String: Any] = ["width": 0.0, "height": 0.0]
  /// Insets of the part of the map nothing covers, map buttons included; nil until laid out.
  private var clearArea: [String: Any]?

  /// Kept across connections, like the map's root view.
  private var guidanceColor: UIColor?

  private var frameClockEnabled = false
  private var displayLink: CADisplayLink?

  private var searchRequest = 0
  private var searchCompletions: [Int: ([CPListItem]) -> Void] = [:]

  private var previewTrip: CPTrip?
  private var previewTripId: String?
  private var choiceIds: [ObjectIdentifier: String] = [:]

  private var navigationSession: CPNavigationSession?
  private var navigationTrip: CPTrip?
  private var maneuvers: [(key: String, maneuver: CPManeuver)] = []

  private var navigationAlertId: String?
  private var alertTemplateId: String?
  private var lastPanTranslation = CGPoint.zero

  // MARK: - Connection

  public func connect(
    interfaceController: CPInterfaceController,
    window: CPWindow,
    contentStyle: UIUserInterfaceStyle,
    makeRootView: () -> UIView?
  ) {
    self.interfaceController = interfaceController
    self.window = window
    if rootView == nil {
      rootView = makeRootView()
    }
    let viewController = CarPlayMapViewController(contentView: rootView)
    window.rootViewController = viewController
    colorScheme = Self.schemeName(contentStyle)

    let template = CPMapTemplate()
    template.mapDelegate = self
    template.automaticallyHidesNavigationBar = false
    mapTemplate = template
    applyGuidanceColor()
    applyMapConfig()
    interfaceController.setRootTemplate(template, animated: false, completion: nil)
    updateFrameClock()
    emit("onConnect", state)
  }

  public func disconnect() {
    resetSearch()
    interfaceController = nil
    window?.rootViewController = nil
    window = nil
    clearArea = nil
    updateFrameClock()
    rootView?.removeFromSuperview()
    mapTemplate = nil
    previewTrip = nil
    previewTripId = nil
    choiceIds = [:]
    navigationSession = nil
    navigationTrip = nil
    maneuvers = []
    navigationAlertId = nil
    alertTemplateId = nil
    emit("onDisconnect", [:])
  }

  /// What JavaScript needs to know when it starts or reconnects.
  var state: [String: Any] {
    var state = layout
    state["connected"] = interfaceController != nil
    state["colorScheme"] = colorScheme
    return state
  }

  private var layout: [String: Any] {
    var layout: [String: Any] = ["safeArea": safeArea, "size": mapSize]
    if let clearArea {
      layout["clearArea"] = clearArea
    }
    return layout
  }

  func mapViewDidLayout(size: CGSize, insets: UIEdgeInsets) {
    let nextSize: [String: Any] = ["width": Double(size.width), "height": Double(size.height)]
    let nextInsets: [String: Any] = [
      "top": Double(insets.top),
      "left": Double(insets.left),
      "bottom": Double(insets.bottom),
      "right": Double(insets.right),
    ]
    let changed =
      !NSDictionary(dictionary: nextSize).isEqual(to: mapSize)
      || !NSDictionary(dictionary: nextInsets).isEqual(to: safeArea)
    mapSize = nextSize
    safeArea = nextInsets
    if changed {
      emit("onLayout", layout)
    }
  }

  /// `frame`: the part of the map view that no panel, bar or map button covers.
  func clearAreaDidLayout(frame: CGRect, in bounds: CGRect) {
    guard frame.width > 0, frame.height > 0 else { return }
    let next: [String: Any] = [
      "top": Double(max(0, frame.minY - bounds.minY)),
      "left": Double(max(0, frame.minX - bounds.minX)),
      "bottom": Double(max(0, bounds.maxY - frame.maxY)),
      "right": Double(max(0, bounds.maxX - frame.maxX)),
    ]
    if let clearArea, NSDictionary(dictionary: next).isEqual(to: clearArea) { return }
    clearArea = next
    emit("onLayout", layout)
  }

  // MARK: - Frame clock

  /// Sends `onFrame` for every frame of the car's display while enabled. JavaScript's own timers
  /// run on the phone's display, which stops when the phone is locked.
  func setFrameClock(_ enabled: Bool) {
    frameClockEnabled = enabled
    updateFrameClock()
  }

  private func updateFrameClock() {
    guard frameClockEnabled, let window else {
      displayLink?.invalidate()
      displayLink = nil
      return
    }
    guard displayLink == nil else { return }
    let link =
      window.screen.displayLink(withTarget: self, selector: #selector(displayLinkDidFire))
      ?? CADisplayLink(target: self, selector: #selector(displayLinkDidFire))
    link.preferredFrameRateRange = CAFrameRateRange(minimum: 20, maximum: 60, preferred: 30)
    link.add(to: .main, forMode: .common)
    displayLink = link
  }

  @objc private func displayLinkDidFire() {
    // Another app is on the car's display: nobody sees the map.
    if window?.templateApplicationScene?.activationState == .background { return }
    emit("onFrame", [:])
  }

  /// The light or dark style CarPlay wants map content drawn in (it follows the car's setting,
  /// not the phone's).
  public func contentStyleDidChange(_ style: UIUserInterfaceStyle) {
    let next = Self.schemeName(style)
    guard next != colorScheme else { return }
    colorScheme = next
    emit("onAppearance", ["colorScheme": next])
  }

  // MARK: - Map template

  /// `leadingButtons` and `trailingButtons`: `[{ id, title }]` (at most two each).
  /// `mapButtons`: `[{ id, systemImage }]` (at most four).
  func configureMap(_ config: [String: Any]) {
    mapConfig = config
    applyMapConfig()
  }

  private func applyMapConfig() {
    guard let template = mapTemplate else { return }
    template.leadingNavigationBarButtons = barButtons(mapConfig["leadingButtons"])
    template.trailingNavigationBarButtons = barButtons(mapConfig["trailingButtons"])
    template.mapButtons = Self.dictionaries(mapConfig["mapButtons"]).prefix(4).map { item in
      let id = Self.string(item["id"])
      let button = CPMapButton { [weak self] _ in
        self?.emit("onMapButton", ["id": id])
      }
      button.image = Self.symbol(Self.string(item["systemImage"]))
      return button
    }
  }

  private func barButtons(_ value: Any?) -> [CPBarButton] {
    Self.dictionaries(value).prefix(2).map { item in
      let id = Self.string(item["id"])
      return CPBarButton(title: Self.string(item["title"])) { [weak self] _ in
        self?.emit("onBarButton", ["id": id])
      }
    }
  }

  /// The guidance panel's background, as `#RRGGBB`. CarPlay picks the text color to match, and
  /// falls back to its own background if a color is too low in contrast.
  func setGuidanceColor(_ hex: String) {
    guard let color = Self.color(hex) else { return }
    guidanceColor = color
    applyGuidanceColor()
  }

  private func applyGuidanceColor() {
    guard let guidanceColor else { return }
    mapTemplate?.guidanceBackgroundColor = guidanceColor
    for item in maneuvers {
      item.maneuver.cardBackgroundColor = guidanceColor
    }
  }

  func setPanning(_ enabled: Bool) {
    guard let template = mapTemplate else { return }
    if enabled {
      template.showPanningInterface(animated: true)
    } else {
      template.dismissPanningInterface(animated: true)
    }
  }

  // MARK: - Search and lists

  func showSearch() {
    guard let interfaceController else { return }
    resetSearch()
    let template = CPSearchTemplate()
    template.delegate = self
    interfaceController.pushTemplate(template, animated: true, completion: nil)
  }

  /// Answers the search text event that carried `requestId`. `items`: `[{ id, title, subtitle }]`.
  func setSearchResults(requestId: Int, items: [[String: Any]]) {
    let listItems = items.map { item -> CPListItem in
      let listItem = CPListItem(
        text: Self.string(item["title"]),
        detailText: item["subtitle"] as? String
      )
      listItem.userInfo = Self.string(item["id"])
      return listItem
    }
    // CarPlay expects every completion handler to be called: answer older ones too.
    for id in searchCompletions.keys.sorted() where id <= requestId {
      searchCompletions.removeValue(forKey: id)?(listItems)
    }
  }

  private func resetSearch() {
    for id in searchCompletions.keys.sorted() {
      searchCompletions.removeValue(forKey: id)?([])
    }
  }

  /// `{ id, title, sections: [{ header?, items: [{ id, title, subtitle?, systemImage? }] }],
  /// emptyTitle?, emptySubtitle? }`. A list with the id of the one on top is updated in place.
  func showList(_ config: [String: Any]) {
    guard let interfaceController else { return }
    let listId = Self.string(config["id"])
    let sections = Self.dictionaries(config["sections"]).map { section -> CPListSection in
      let items = Self.dictionaries(section["items"]).map { item -> CPListItem in
        let itemId = Self.string(item["id"])
        let listItem = CPListItem(
          text: Self.string(item["title"]),
          detailText: item["subtitle"] as? String,
          image: (item["systemImage"] as? String).flatMap { UIImage(systemName: $0) }
        )
        listItem.handler = { [weak self] _, completion in
          self?.emit("onListSelect", ["listId": listId, "itemId": itemId])
          completion()
        }
        return listItem
      }
      return CPListSection(
        items: items,
        header: section["header"] as? String,
        sectionIndexTitle: nil
      )
    }

    if let top = interfaceController.topTemplate as? CPListTemplate,
      top.userInfo as? String == listId
    {
      top.updateSections(sections)
      return
    }
    let template = CPListTemplate(title: config["title"] as? String, sections: sections)
    template.userInfo = listId
    if let emptyTitle = config["emptyTitle"] as? String {
      template.emptyViewTitleVariants = [emptyTitle]
    }
    if let emptySubtitle = config["emptySubtitle"] as? String {
      template.emptyViewSubtitleVariants = [emptySubtitle]
    }
    interfaceController.pushTemplate(template, animated: true, completion: nil)
  }

  func popToRoot() {
    guard let interfaceController, interfaceController.templates.count > 1 else { return }
    resetSearch()
    interfaceController.popToRootTemplate(animated: true, completion: nil)
  }

  // MARK: - Trip previews

  /// `{ id, destinationName, destination: { lat, lon }, origin?: { lat, lon }, startTitle,
  /// choices: [{ id, summaryVariants, additionalInformationVariants, selectionSummaryVariants,
  /// distance: { value, unit }, timeSeconds }] }`
  func showTripPreviews(_ config: [String: Any]) {
    guard let template = mapTemplate else { return }
    let trip = makeTrip(config)
    previewTrip = trip
    previewTripId = Self.string(config["id"])
    let text = CPTripPreviewTextConfiguration(
      startButtonTitle: config["startTitle"] as? String,
      additionalRoutesButtonTitle: config["moreRoutesTitle"] as? String,
      overviewButtonTitle: config["overviewTitle"] as? String
    )
    template.showTripPreviews([trip], textConfiguration: text)
    if let first = Self.dictionaries(config["choices"]).first {
      template.updateEstimates(Self.estimates(first), for: trip)
    }
  }

  func hideTripPreviews() {
    previewTrip = nil
    previewTripId = nil
    mapTemplate?.hideTripPreviews()
  }

  private func makeTrip(_ config: [String: Any]) -> CPTrip {
    choiceIds = [:]
    let choices = Self.dictionaries(config["choices"]).map { item -> CPRouteChoice in
      let choice = CPRouteChoice(
        summaryVariants: Self.strings(item["summaryVariants"]),
        additionalInformationVariants: Self.strings(item["additionalInformationVariants"]),
        selectionSummaryVariants: Self.strings(item["selectionSummaryVariants"])
      )
      choiceIds[ObjectIdentifier(choice)] = Self.string(item["id"])
      return choice
    }
    let destination = Self.mapItem(
      config["destination"], name: config["destinationName"] as? String)
    let origin = Self.mapItem(config["origin"], name: nil)
    return CPTrip(origin: origin, destination: destination, routeChoices: choices)
  }

  // MARK: - Navigation

  /// Starts guidance for a trip described like `showTripPreviews` (one choice is enough).
  func startNavigation(_ config: [String: Any]) {
    guard let template = mapTemplate else { return }
    if navigationSession != nil {
      finishNavigation(arrived: false)
    }
    if let interfaceController, interfaceController.templates.count > 1 {
      interfaceController.popToRootTemplate(animated: false, completion: nil)
    }
    template.hideTripPreviews()
    previewTrip = nil
    previewTripId = nil
    let trip = makeTrip(config)
    navigationTrip = trip
    maneuvers = []
    navigationSession = template.startNavigationSession(for: trip)
  }

  /// `{ maneuvers: [{ key, instructionVariants, symbol, distance: { value, unit }, timeSeconds }],
  /// trip: { distance: { value, unit }, timeSeconds } }`. The first maneuver is the next one;
  /// its estimates count down on every call.
  func updateGuidance(_ config: [String: Any]) {
    guard let session = navigationSession else { return }
    let items = Self.dictionaries(config["maneuvers"])
    let keys = items.map { Self.string($0["key"]) }
    if keys != maneuvers.map(\.key) {
      maneuvers = items.map { item in
        let key = Self.string(item["key"])
        // Keep the objects CarPlay already shows, so the panel doesn't flash.
        if let existing = maneuvers.first(where: { $0.key == key }) {
          return existing
        }
        let maneuver = CPManeuver()
        maneuver.instructionVariants = Self.strings(item["instructionVariants"])
        maneuver.symbolImage = Self.symbol(Self.string(item["symbol"]))
        maneuver.initialTravelEstimates = Self.estimates(item)
        maneuver.cardBackgroundColor = guidanceColor
        return (key: key, maneuver: maneuver)
      }
      session.upcomingManeuvers = maneuvers.map(\.maneuver)
    }
    if let first = items.first, let current = maneuvers.first {
      session.updateEstimates(Self.estimates(first), for: current.maneuver)
    }
    if let trip = navigationTrip, let overall = config["trip"] as? [String: Any] {
      mapTemplate?.updateEstimates(Self.estimates(overall), for: trip)
    }
  }

  /// Shows "Rerouting…" (or loading) in place of the maneuver until the next `updateGuidance`.
  func pauseNavigation(reason: String, description: String?) {
    guard let session = navigationSession else { return }
    maneuvers = []
    session.pauseTrip(
      for: reason == "rerouting" ? .rerouting : .loading,
      description: description
    )
  }

  func finishNavigation(arrived: Bool) {
    guard let session = navigationSession else { return }
    navigationSession = nil
    navigationTrip = nil
    maneuvers = []
    if arrived {
      session.finishTrip()
    } else {
      session.cancelTrip()
    }
  }

  // MARK: - Alerts

  /// `{ id, titleVariants, subtitleVariants?, systemImage?, actionTitle, durationSeconds }`
  func presentNavigationAlert(_ config: [String: Any]) {
    guard let template = mapTemplate else { return }
    let action = CPAlertAction(title: Self.string(config["actionTitle"]), style: .cancel) {
      [weak self] _ in
      self?.dismissNavigationAlert()
    }
    let alert = CPNavigationAlert(
      titleVariants: Self.strings(config["titleVariants"]),
      subtitleVariants: Self.strings(config["subtitleVariants"]),
      image: (config["systemImage"] as? String).flatMap { UIImage(systemName: $0) },
      primaryAction: action,
      secondaryAction: nil,
      duration: Self.double(config["durationSeconds"])
    )
    let id = Self.string(config["id"])
    let present = { [weak self] in
      self?.navigationAlertId = id
      template.present(navigationAlert: alert, animated: true)
    }
    if template.currentNavigationAlert != nil {
      // One alert at a time: the newer camera replaces the older one.
      navigationAlertId = nil
      template.dismissNavigationAlert(animated: false) { _ in present() }
    } else {
      present()
    }
  }

  func dismissNavigationAlert() {
    guard let template = mapTemplate, template.currentNavigationAlert != nil else { return }
    template.dismissNavigationAlert(animated: true) { _ in }
  }

  /// `{ id, titleVariants, actions: [{ id, title, style: 'default' | 'cancel' | 'destructive' }] }`
  func presentAlert(_ config: [String: Any]) {
    guard let interfaceController else { return }
    let alertId = Self.string(config["id"])
    let actions = Self.dictionaries(config["actions"]).prefix(2).map { item -> CPAlertAction in
      let actionId = Self.string(item["id"])
      let style: CPAlertAction.Style
      switch item["style"] as? String {
      case "cancel": style = .cancel
      case "destructive": style = .destructive
      default: style = .default
      }
      return CPAlertAction(title: Self.string(item["title"]), style: style) { [weak self] _ in
        self?.dismissAlert()
        self?.emit("onAlertAction", ["alertId": alertId, "actionId": actionId])
      }
    }
    let template = CPAlertTemplate(
      titleVariants: Self.strings(config["titleVariants"]),
      actions: Array(actions)
    )
    let present = { [weak self] in
      self?.alertTemplateId = alertId
      interfaceController.presentTemplate(template, animated: true, completion: nil)
    }
    if interfaceController.presentedTemplate != nil {
      interfaceController.dismissTemplate(animated: false) { _, _ in present() }
    } else {
      present()
    }
  }

  func dismissAlert() {
    guard let interfaceController, interfaceController.presentedTemplate != nil else { return }
    alertTemplateId = nil
    interfaceController.dismissTemplate(animated: true, completion: nil)
  }

  // MARK: - Helpers

  private func emit(_ name: String, _ body: [String: Any]) {
    eventSink?(name, body)
  }

  private static func schemeName(_ style: UIUserInterfaceStyle) -> String {
    style == .light ? "light" : "dark"
  }

  private static func string(_ value: Any?) -> String {
    value as? String ?? ""
  }

  private static func double(_ value: Any?) -> Double {
    (value as? NSNumber)?.doubleValue ?? 0
  }

  private static func strings(_ value: Any?) -> [String] {
    (value as? [Any])?.compactMap { $0 as? String } ?? []
  }

  private static func dictionaries(_ value: Any?) -> [[String: Any]] {
    (value as? [Any])?.compactMap { $0 as? [String: Any] } ?? []
  }

  /// An SF Symbol by name, or a plain arrow when the system doesn't have that name.
  private static func symbol(_ name: String) -> UIImage? {
    UIImage(systemName: name) ?? UIImage(systemName: "arrow.up")
  }

  private static func color(_ hex: String) -> UIColor? {
    guard hex.hasPrefix("#"), hex.count == 7, let value = UInt32(hex.dropFirst(), radix: 16) else {
      return nil
    }
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255,
      green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255,
      alpha: 1
    )
  }

  private static func mapItem(_ value: Any?, name: String?) -> MKMapItem {
    let point = value as? [String: Any] ?? [:]
    let coordinate = CLLocationCoordinate2D(
      latitude: double(point["lat"]),
      longitude: double(point["lon"])
    )
    let item = MKMapItem(placemark: MKPlacemark(coordinate: coordinate))
    item.name = name
    return item
  }

  /// `{ distance: { value, unit: 'feet' | 'miles' | 'meters' | 'kilometers' }, timeSeconds }`
  private static func estimates(_ value: [String: Any]) -> CPTravelEstimates {
    let distance = value["distance"] as? [String: Any] ?? [:]
    let unit: UnitLength
    switch distance["unit"] as? String {
    case "feet": unit = .feet
    case "miles": unit = .miles
    case "kilometers": unit = .kilometers
    default: unit = .meters
    }
    return CPTravelEstimates(
      distanceRemaining: Measurement(value: double(distance["value"]), unit: unit),
      timeRemaining: double(value["timeSeconds"])
    )
  }
}

// MARK: - CPMapTemplateDelegate

extension CarPlayCoordinator: CPMapTemplateDelegate {
  public func mapTemplate(
    _ mapTemplate: CPMapTemplate,
    selectedPreviewFor trip: CPTrip,
    using routeChoice: CPRouteChoice
  ) {
    emit(
      "onRouteChoiceSelected",
      [
        "tripId": previewTripId ?? "",
        "choiceId": choiceIds[ObjectIdentifier(routeChoice)] ?? "",
      ]
    )
  }

  public func mapTemplate(
    _ mapTemplate: CPMapTemplate,
    startedTrip trip: CPTrip,
    using routeChoice: CPRouteChoice
  ) {
    emit(
      "onTripStart",
      [
        "tripId": previewTripId ?? "",
        "choiceId": choiceIds[ObjectIdentifier(routeChoice)] ?? "",
      ]
    )
  }

  public func mapTemplateDidCancelNavigation(_ mapTemplate: CPMapTemplate) {
    navigationSession = nil
    navigationTrip = nil
    maneuvers = []
    emit("onNavigationCancelled", [:])
  }

  public func mapTemplate(
    _ mapTemplate: CPMapTemplate,
    didDismiss navigationAlert: CPNavigationAlert,
    dismissalContext: CPNavigationAlert.DismissalContext
  ) {
    guard let id = navigationAlertId else { return }
    navigationAlertId = nil
    let reason: String
    switch dismissalContext {
    case .timeout: reason = "timeout"
    case .userDismissed: reason = "user"
    default: reason = "system"
    }
    emit("onNavigationAlertDismissed", ["id": id, "reason": reason])
  }

  public func mapTemplateDidShowPanningInterface(_ mapTemplate: CPMapTemplate) {
    emit("onPanning", ["active": true])
  }

  public func mapTemplateDidDismissPanningInterface(_ mapTemplate: CPMapTemplate) {
    emit("onPanning", ["active": false])
  }

  public func mapTemplate(
    _ mapTemplate: CPMapTemplate, panWith direction: CPMapTemplate.PanDirection
  ) {
    var dx = 0.0
    var dy = 0.0
    if direction.contains(.left) { dx -= 1 }
    if direction.contains(.right) { dx += 1 }
    if direction.contains(.up) { dy -= 1 }
    if direction.contains(.down) { dy += 1 }
    emit("onPan", ["kind": "step", "dx": dx, "dy": dy])
  }

  public func mapTemplateDidBeginPanGesture(_ mapTemplate: CPMapTemplate) {
    lastPanTranslation = .zero
  }

  public func mapTemplate(
    _ mapTemplate: CPMapTemplate,
    didUpdatePanGestureWithTranslation translation: CGPoint,
    velocity: CGPoint
  ) {
    let dx = Double(translation.x - lastPanTranslation.x)
    let dy = Double(translation.y - lastPanTranslation.y)
    lastPanTranslation = translation
    emit("onPan", ["kind": "drag", "dx": dx, "dy": dy])
  }
}

// MARK: - CPSearchTemplateDelegate

extension CarPlayCoordinator: CPSearchTemplateDelegate {
  public func searchTemplate(
    _ searchTemplate: CPSearchTemplate,
    updatedSearchText searchText: String,
    completionHandler: @escaping ([CPListItem]) -> Void
  ) {
    searchRequest += 1
    searchCompletions[searchRequest] = completionHandler
    emit("onSearchText", ["text": searchText, "requestId": searchRequest])
  }

  public func searchTemplate(
    _ searchTemplate: CPSearchTemplate,
    selectedResult item: CPListItem,
    completionHandler: @escaping () -> Void
  ) {
    emit("onSearchSelect", ["id": item.userInfo as? String ?? ""])
    completionHandler()
  }

  public func searchTemplateSearchButtonPressed(_ searchTemplate: CPSearchTemplate) {
    emit("onSearchSubmit", [:])
  }
}

/// The CarPlay window's only view controller. It shows the map, and nothing else can be seen.
final class CarPlayMapViewController: UIViewController {
  private let contentView: UIView?

  init(contentView: UIView?) {
    self.contentView = contentView
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    guard let contentView else { return }
    contentView.removeFromSuperview()
    contentView.frame = view.bounds
    contentView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(contentView)
    view.addSubview(ClearAreaProbe())
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    CarPlayCoordinator.shared.mapViewDidLayout(size: view.bounds.size, insets: view.safeAreaInsets)
  }

  override func viewSafeAreaInsetsDidChange() {
    super.viewSafeAreaInsetsDidChange()
    CarPlayCoordinator.shared.mapViewDidLayout(size: view.bounds.size, insets: view.safeAreaInsets)
  }
}

/// Draws nothing: follows the window's `mapButtonSafeAreaLayoutGuide` and reports where it is, also
/// when only the buttons move and the map view itself isn't laid out again.
private final class ClearAreaProbe: UIView {
  init() {
    super.init(frame: .zero)
    translatesAutoresizingMaskIntoConstraints = false
    isUserInteractionEnabled = false
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not used")
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    // The guide belongs to the window, so the constraints have to wait for it. UIKit drops them
    // when the view leaves it.
    guard let guide = (window as? CPWindow)?.mapButtonSafeAreaLayoutGuide else { return }
    NSLayoutConstraint.activate([
      topAnchor.constraint(equalTo: guide.topAnchor),
      leftAnchor.constraint(equalTo: guide.leftAnchor),
      bottomAnchor.constraint(equalTo: guide.bottomAnchor),
      rightAnchor.constraint(equalTo: guide.rightAnchor),
    ])
  }

  // Auto Layout moves a view through these.
  override var center: CGPoint {
    didSet { report() }
  }

  override var bounds: CGRect {
    didSet { report() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    report()
  }

  private func report() {
    guard window != nil, let superview else { return }
    CarPlayCoordinator.shared.clearAreaDidLayout(frame: frame, in: superview.bounds)
  }
}
