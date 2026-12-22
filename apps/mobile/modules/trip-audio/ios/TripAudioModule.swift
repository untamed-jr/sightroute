import ExpoModulesCore

/// The JavaScript side of `TripAudioEngine`: guidance voice, chimes and "is a call active".
public final class TripAudioModule: Module {
  private let engine = TripAudioEngine()

  public func definition() -> ModuleDefinition {
    Name("SightrouteTripAudio")

    Events("onCallChange", "onSpeechEnd")

    OnCreate { [weak self] in
      self?.engine.onCallChange = { [weak self] active in
        self?.sendEvent("onCallChange", ["active": active])
      }
      self?.engine.onSpeechEnd = { [weak self] payload in
        self?.sendEvent("onSpeechEnd", payload)
      }
      self?.engine.start()
    }

    OnDestroy { [weak self] in
      self?.engine.shutDown()
    }

    Function("isCallActive") { () -> Bool in
      return self.engine.isCallActive
    }

    Function("speak") { (id: String, text: String, language: String) in
      self.engine.speak(id: id, text: text, language: language)
    }

    Function("stopSpeaking") {
      self.engine.stopSpeaking()
    }

    Function("loadSound") { (name: String, uri: String) in
      self.engine.loadSound(name: name, uri: uri)
    }

    Function("playSound") { (name: String) in
      self.engine.playSound(name: name)
    }
  }
}
