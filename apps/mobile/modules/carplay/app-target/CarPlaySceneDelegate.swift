import CarPlay
internal import Expo
import React
internal import SightrouteCarPlay
import UIKit

/// The CarPlay scene. Named in Info.plist under `CPTemplateApplicationSceneSessionRoleApplication`.
///
/// This file is copied into the app target by `plugins/withCarPlay.cjs` (only the app target can
/// reach the React Native factory the app delegate owns). Everything else lives in the
/// `SightrouteCarPlay` pod.
@objc(CarPlaySceneDelegate)
class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController,
    to window: CPWindow
  ) {
    CarPlayCoordinator.shared.connect(
      interfaceController: interfaceController,
      window: window,
      contentStyle: templateApplicationScene.contentStyle
    ) {
      Self.makeMapRootView()
    }
  }

  func contentStyleDidChange(_ contentStyle: UIUserInterfaceStyle) {
    CarPlayCoordinator.shared.contentStyleDidChange(contentStyle)
  }

  func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didDisconnect interfaceController: CPInterfaceController,
    from window: CPWindow
  ) {
    CarPlayCoordinator.shared.disconnect()
  }

  /// A second React Native surface on the app's one JavaScript runtime. Creating it also starts
  /// the runtime when CarPlay launches the app and the phone scene has not connected.
  private static func makeMapRootView() -> UIView? {
    guard let provider = UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider,
      let factory = provider.reactNativeFactory as? ExpoReactNativeFactory
    else {
      return nil
    }
    // Root views are normally handed to every app-delegate subscriber. The splash screen's
    // subscriber draws the launch image over the view and keeps a single reference to it, which
    // would put an image in the CarPlay window and lose track of the phone's. Skip that step for
    // this one view.
    let configuration =
      factory.rootViewFactory.value(forKey: "_configuration") as? RCTRootViewFactoryConfiguration
    let customize = configuration?.customizeRootView
    configuration?.customizeRootView = nil
    defer { configuration?.customizeRootView = customize }
    return factory.recreateRootView(
      withBundleURL: nil,
      moduleName: CarPlayCoordinator.surfaceModuleName,
      initialProps: nil,
      launchOptions: nil
    )
  }
}
