import AVFoundation
import ExpoModulesCore
import Speech

/// Voce per l'assistente: dettatura (riconoscimento vocale di iOS, con testo
/// parziale in tempo reale e volume del microfono) e lettura ad alta voce
/// delle risposte (sintesi vocale di sistema).
public class SpeechDictationModule: Module {
  private let engine = AVAudioEngine()
  private var recognizer: SFSpeechRecognizer?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var running = false
  /// Cambia a ogni avvio/annullamento: le risposte di un riconoscimento
  /// vecchio (che arrivano in ritardo) non devono toccare quello nuovo.
  private var generation = 0
  private var lastLevelAt: CFTimeInterval = 0

  private let synth = AVSpeechSynthesizer()
  private var speakDelegate: SpeakDelegate?

  public func definition() -> ModuleDefinition {
    Name("SpeechDictation")
    Events("onResult", "onEnd", "onError", "onLevel", "onSpeakEnd")

    AsyncFunction("requestPermissions") { (promise: Promise) in
      SFSpeechRecognizer.requestAuthorization { status in
        guard status == .authorized else {
          promise.resolve(false)
          return
        }
        if #available(iOS 17.0, *) {
          AVAudioApplication.requestRecordPermission { granted in promise.resolve(granted) }
        } else {
          AVAudioSession.sharedInstance().requestRecordPermission { granted in promise.resolve(granted) }
        }
      }
    }

    Function("start") { (locale: String) in
      DispatchQueue.main.async { [weak self] in self?.startRecognition(locale) }
    }
    Function("stop") {
      DispatchQueue.main.async { [weak self] in self?.finishAudio() }
    }
    Function("cancel") {
      DispatchQueue.main.async { [weak self] in self?.cancelRecognition() }
    }
    Function("speak") { (text: String, locale: String) in
      DispatchQueue.main.async { [weak self] in self?.speak(text, locale) }
    }
    Function("stopSpeaking") {
      DispatchQueue.main.async { [weak self] in self?.synth.stopSpeaking(at: .immediate) }
    }
  }

  // MARK: Dettatura

  private func startRecognition(_ locale: String) {
    cancelRecognition()
    synth.stopSpeaking(at: .immediate)

    guard let rec = SFSpeechRecognizer(locale: Locale(identifier: locale)), rec.isAvailable else {
      sendEvent("onError", ["message": "Riconoscimento vocale non disponibile"])
      sendEvent("onEnd", [:])
      return
    }
    recognizer = rec

    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker, .allowBluetooth])
      try session.setActive(true, options: .notifyOthersOnDeactivation)
    } catch {
      sendEvent("onError", ["message": "Audio non disponibile"])
      sendEvent("onEnd", [:])
      return
    }

    generation += 1
    let gen = generation
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true
    request = req

    let input = engine.inputNode
    // Senza microfono utilizzabile (es. simulatore senza ingresso audio) il
    // formato ha frequenza 0 e installTap lancia un'eccezione che chiude l'app.
    let hw = input.outputFormat(forBus: 0)
    guard hw.sampleRate > 0, hw.channelCount > 0 else {
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      sendEvent("onError", ["message": "Nessun microfono disponibile"])
      sendEvent("onEnd", [:])
      return
    }
    input.removeTap(onBus: 0)
    // format: nil → il motore usa il formato reale del microfono (niente disaccordi).
    input.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self] buffer, _ in
      guard let self = self else { return }
      self.request?.append(buffer)
      self.reportLevel(buffer)
    }

    engine.prepare()
    do {
      try engine.start()
    } catch {
      cleanup()
      sendEvent("onError", ["message": "Microfono non disponibile"])
      sendEvent("onEnd", [:])
      return
    }
    running = true

    task = rec.recognitionTask(with: req) { [weak self] result, error in
      guard let self = self, gen == self.generation else { return }
      if let result = result {
        self.sendEvent("onResult", [
          "text": result.bestTranscription.formattedString,
          "isFinal": result.isFinal,
        ])
      }
      if error != nil || result?.isFinal == true {
        DispatchQueue.main.async {
          guard gen == self.generation else { return }
          self.cleanup()
          self.sendEvent("onEnd", [:])
        }
      }
    }
  }

  /// Smette di ascoltare ma lascia chiudere il riconoscimento (arriva il testo finale).
  private func finishAudio() {
    guard running else { return }
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    request?.endAudio()
  }

  private func cancelRecognition() {
    guard running || task != nil else { return }
    generation += 1
    task?.cancel()
    cleanup()
  }

  private func cleanup() {
    if engine.isRunning { engine.stop() }
    engine.inputNode.removeTap(onBus: 0)
    request?.endAudio()
    request = nil
    task = nil
    running = false
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func reportLevel(_ buffer: AVAudioPCMBuffer) {
    let now = CACurrentMediaTime()
    guard now - lastLevelAt > 0.065, let data = buffer.floatChannelData?[0] else { return }
    lastLevelAt = now
    let n = Int(buffer.frameLength)
    if n == 0 { return }
    var sum: Float = 0
    for i in 0..<n { sum += data[i] * data[i] }
    let rms = sqrt(sum / Float(n))
    // da amplitudine a 0–1 (parlato normale ≈ 0.02–0.15)
    let level = min(1, max(0, Double(rms) * 7))
    sendEvent("onLevel", ["level": level])
  }

  // MARK: Lettura ad alta voce

  private func speak(_ text: String, _ locale: String) {
    cancelRecognition()
    synth.stopSpeaking(at: .immediate)
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
      try session.setActive(true)
    } catch {}
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = AVSpeechSynthesisVoice(language: locale)
    utterance.rate = AVSpeechUtteranceDefaultSpeechRate
    let delegate = SpeakDelegate { [weak self] in
      self?.sendEvent("onSpeakEnd", [:])
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    speakDelegate = delegate
    synth.delegate = delegate
    synth.speak(utterance)
  }
}

private final class SpeakDelegate: NSObject, AVSpeechSynthesizerDelegate {
  let done: () -> Void
  init(done: @escaping () -> Void) { self.done = done }
  func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { done() }
  func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { done() }
}
