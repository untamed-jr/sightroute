import AVFoundation
import CallKit
import Foundation

/// Plays guidance the way Apple's CarPlay Developer Guide ("Voice prompts") requires, and keeps
/// quiet during calls.
///
/// - The app's audio session is `.playback`, mode `.voicePrompt`, with
///   `.interruptSpokenAudioAndMixWithOthers` and `.duckOthers`. The mode is what sends prompts to
///   the car's separate voice channel.
/// - The session is active only while something plays, plus a short gap so that a chime and the
///   line after it share one activation. Letting it go brings other audio back up.
/// - While any call is ringing, dialling, connected or on hold, nothing plays and the session is
///   not activated. A call that starts stops what is playing at once.
///
/// Only the yes/no "a call is active" is ever read from CallKit. `CXCall` has no name or number,
/// and its identifier is not read.
///
/// All state is confined to `queue`, except the call state, which JavaScript reads directly.
final class TripAudioEngine: NSObject {
  /// Set before `start`, called on `queue`.
  var onCallChange: ((Bool) -> Void)?
  var onSpeechEnd: (([String: Any]) -> Void)?

  /// Long enough to cover the gap between a chime and its voice line.
  private static let releaseDelay: TimeInterval = 0.6

  private let queue = DispatchQueue(label: "app.sightroute.tripaudio", qos: .userInitiated)
  private let callObserver = CXCallObserver()
  private let callLock = NSLock()
  private var callActive = false

  private var synthesizer = AVSpeechSynthesizer()
  private var currentUtterance: AVSpeechUtterance?
  private var currentId: String?
  private var currentOutput: String?

  private var soundURLs: [String: URL] = [:]
  private var players: [String: AVAudioPlayer] = [:]

  /// Bumped whenever something starts or a new release is planned, so an older one does nothing.
  private var releaseToken = 0

  /// Asked of iOS every time, never remembered: a change missed while the app was suspended must
  /// not keep a whole trip silent. A missed change is also announced now.
  var isCallActive: Bool {
    let active = anyCall()
    callLock.lock()
    let changed = active != callActive
    callLock.unlock()
    if changed {
      queue.async { [weak self] in self?.refreshCallState() }
    }
    return active
  }

  private func anyCall() -> Bool {
    return callObserver.calls.contains { !$0.hasEnded }
  }

  // MARK: - Lifetime

  func start() {
    queue.async { [weak self] in
      guard let self else { return }
      self.setUpSynthesizer()
      self.callObserver.setDelegate(self, queue: self.queue)
      self.refreshCallState()
    }
    let center = NotificationCenter.default
    center.addObserver(
      self,
      selector: #selector(handleInterruption(_:)),
      name: AVAudioSession.interruptionNotification,
      object: nil
    )
    center.addObserver(
      self,
      selector: #selector(handleMediaServicesReset(_:)),
      name: AVAudioSession.mediaServicesWereResetNotification,
      object: nil
    )
  }

  func shutDown() {
    NotificationCenter.default.removeObserver(self)
    queue.async {
      self.callObserver.setDelegate(nil, queue: nil)
      self.stopEverything(outcome: "stopped")
      self.releaseSession()
    }
  }

  private func setUpSynthesizer() {
    synthesizer = AVSpeechSynthesizer()
    // The app's session (configured below), not a separate one that the system sets up its own way.
    synthesizer.usesApplicationAudioSession = true
    synthesizer.delegate = self
  }

  // MARK: - Speech

  func speak(id: String, text: String, language: String) {
    queue.async { [weak self] in
      guard let self else { return }
      if self.currentId != nil {
        self.synthesizer.stopSpeaking(at: .immediate)
        self.finishSpeech(outcome: "stopped")
      }
      self.currentId = id
      self.currentOutput = nil
      if let refusal = self.beginPrompt() {
        self.finishSpeech(outcome: refusal)
        return
      }
      let utterance = AVSpeechUtterance(string: text)
      // Nil when the phone has no voice for the language: iOS then uses its default voice.
      utterance.voice = AVSpeechSynthesisVoice(language: language)
      self.currentUtterance = utterance
      self.synthesizer.speak(utterance)
    }
  }

  func stopSpeaking() {
    queue.async { [weak self] in
      guard let self else { return }
      self.synthesizer.stopSpeaking(at: .immediate)
      self.finishSpeech(outcome: "stopped")
    }
  }

  /// Reports the end of the current line, once: later callbacks find no current line.
  private func finishSpeech(outcome: String) {
    guard let id = currentId else { return }
    var payload: [String: Any] = ["id": id, "outcome": outcome]
    if let output = currentOutput {
      payload["output"] = output
    }
    currentId = nil
    currentUtterance = nil
    currentOutput = nil
    onSpeechEnd?(payload)
    planRelease(after: Self.releaseDelay)
  }

  // MARK: - Sounds

  func loadSound(name: String, uri: String) {
    queue.async { [weak self] in
      guard let self, let url = URL(string: uri), url.isFileURL else { return }
      self.soundURLs[name] = url
      self.players[name] = self.makePlayer(url)
    }
  }

  func playSound(name: String) {
    queue.async { [weak self] in
      guard let self, let url = self.soundURLs[name] else { return }
      guard let player = self.players[name] ?? self.makePlayer(url) else { return }
      self.players[name] = player
      guard self.beginPrompt() == nil else {
        self.planRelease(after: Self.releaseDelay)
        return
      }
      player.currentTime = 0
      player.play()
      self.planRelease(after: player.duration + Self.releaseDelay)
    }
  }

  private func makePlayer(_ url: URL) -> AVAudioPlayer? {
    guard let player = try? AVAudioPlayer(contentsOf: url) else { return nil }
    player.prepareToPlay()
    return player
  }

  // MARK: - Audio session

  /// Makes the session ready for a prompt. Returns nil when it may play, otherwise why not.
  private func beginPrompt() -> String? {
    refreshCallState()
    if isCallActive { return "blocked" }
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(
        .playback,
        mode: .voicePrompt,
        options: [.interruptSpokenAudioAndMixWithOthers, .duckOthers]
      )
      // "Your app shouldn't issue prompts at this time": Siri or dictation is listening.
      if session.promptStyle == .none { return "blocked" }
      releaseToken += 1
      try session.setActive(true)
      return nil
    } catch {
      return "failed"
    }
  }

  private func planRelease(after delay: TimeInterval) {
    releaseToken += 1
    let token = releaseToken
    queue.asyncAfter(deadline: .now() + delay) { [weak self] in
      guard let self, token == self.releaseToken else { return }
      // A line still being spoken plans its own release when it ends.
      if self.currentId != nil { return }
      if self.players.values.contains(where: { $0.isPlaying }) {
        self.planRelease(after: Self.releaseDelay)
        return
      }
      self.releaseSession()
    }
  }

  private func releaseSession() {
    releaseToken += 1
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func stopEverything(outcome: String) {
    synthesizer.stopSpeaking(at: .immediate)
    finishSpeech(outcome: outcome)
    for player in players.values where player.isPlaying {
      player.stop()
    }
  }

  // MARK: - Interruptions

  @objc private func handleInterruption(_ notification: Notification) {
    guard
      let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: raw)
    else { return }
    queue.async { [weak self] in
      guard let self else { return }
      if type == .began {
        // Dropped, not resumed: a direction cut off by Siri is out of date afterwards. Clearing
        // the synthesizer also keeps it from staying paused with later lines queued behind it.
        self.stopEverything(outcome: "stopped")
      } else {
        // expo-audio reactivates the app's session when an interruption ends, even with nothing
        // to play, which would keep music low. Let it go unless a prompt has started.
        self.planRelease(after: 1)
      }
    }
  }

  @objc private func handleMediaServicesReset(_ notification: Notification) {
    queue.async { [weak self] in
      guard let self else { return }
      // The old objects are dead; new ones are made here and on the next chime.
      self.finishSpeech(outcome: "stopped")
      self.players.removeAll()
      self.setUpSynthesizer()
      self.planRelease(after: 1)
    }
  }

  // MARK: - Calls

  /// Reads whether any call is active and, on a change, tells JavaScript. On `queue`.
  private func refreshCallState() {
    let active = anyCall()
    callLock.lock()
    let changed = active != callActive
    callActive = active
    callLock.unlock()
    guard changed else { return }
    if active {
      stopEverything(outcome: "blocked")
      releaseSession()
    }
    onCallChange?(active)
  }

  /// The kind of output in use. Never the device's name.
  private static func outputKind() -> String {
    guard let port = AVAudioSession.sharedInstance().currentRoute.outputs.first?.portType else {
      return "other"
    }
    if port == .carAudio { return "carplay" }
    if port == .bluetoothA2DP || port == .bluetoothHFP || port == .bluetoothLE {
      return "bluetooth"
    }
    if port == .builtInSpeaker || port == .builtInReceiver { return "phone" }
    return "other"
  }
}

extension TripAudioEngine: CXCallObserverDelegate {
  func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    // On `queue`, as asked in `setDelegate`. `call` itself is not needed.
    refreshCallState()
  }
}

extension TripAudioEngine: AVSpeechSynthesizerDelegate {
  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didStart utterance: AVSpeechUtterance
  ) {
    queue.async { [weak self] in
      guard let self, utterance === self.currentUtterance else { return }
      self.currentOutput = Self.outputKind()
    }
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didFinish utterance: AVSpeechUtterance
  ) {
    queue.async { [weak self] in
      guard let self, utterance === self.currentUtterance else { return }
      self.finishSpeech(outcome: "spoken")
    }
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didCancel utterance: AVSpeechUtterance
  ) {
    queue.async { [weak self] in
      guard let self, utterance === self.currentUtterance else { return }
      self.finishSpeech(outcome: "stopped")
    }
  }
}
