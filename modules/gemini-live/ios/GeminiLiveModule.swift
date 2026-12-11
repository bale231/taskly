import AVFoundation
import ExpoModulesCore

/// Conversazione vocale in tempo reale con Gemini Live.
///
/// Tutto l'audio resta qui, in nativo: il microfono (con cancellazione
/// dell'eco di iOS, così si può interrompere l'assistente parlando sopra)
/// viene convertito in PCM 16 kHz e spedito sul WebSocket; l'audio in arrivo
/// (PCM 24 kHz) si riproduce subito, a pezzi. A JS arrivano solo eventi
/// leggeri: trascrizioni, richieste di strumenti, volumi.
public class GeminiLiveModule: Module {
  private var task: URLSessionWebSocketTask?
  private var urlSession: URLSession?
  private var socketDelegate: LiveSocketDelegate?
  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?

  /// Cambia a ogni start/stop: i callback di una sessione vecchia si ignorano.
  private var gen = 0
  private var ready = false
  private var ended = true
  private var hasEchoCancellation = false
  /// false = solo ascolto (anteprima di una voce): il microfono resta spento.
  private var listenMic = true
  private var pending = 0
  private var playGen = 0
  /// Dopo un tocco sulla sfera si scarta l'audio fino a fine turno.
  private var dropAudio = false
  // Ricampionamento manuale del microfono (qualunque formato → 16 kHz mono).
  private var carry: [Float] = []
  private var resPos: Double = 0
  private var sentFrames = 0
  private var micBuffers = 0
  private var lastDebugAt: CFTimeInterval = 0
  /// Dopo che l'assistente smette di parlare il microfono resta muto ancora un attimo (coda dell'eco).
  private var micMuteUntil: CFTimeInterval = 0
  private var lastInLevel: CFTimeInterval = 0
  private var lastOutLevel: CFTimeInterval = 0

  private let outFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!

  public func definition() -> ModuleDefinition {
    Name("GeminiLive")
    Events("onReady", "onInputText", "onOutputText", "onToolCall", "onTurnComplete", "onInterrupted",
           "onSpeaking", "onLevel", "onOutLevel", "onGoAway", "onClosed")

    AsyncFunction("requestMicrophone") { (promise: Promise) in
      if #available(iOS 17.0, *) {
        AVAudioApplication.requestRecordPermission { granted in promise.resolve(granted) }
      } else {
        AVAudioSession.sharedInstance().requestRecordPermission { granted in promise.resolve(granted) }
      }
    }
    Function("start") { (url: String, setup: String, listen: Bool) in
      DispatchQueue.main.async { [weak self] in self?.start(url, setup, listen) }
    }
    Function("sendJSON") { (json: String) in
      self.task?.send(.string(json)) { _ in }
    }
    Function("interrupt") {
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        self.dropAudio = true
        self.stopPlayback()
      }
    }
    Function("stop") {
      DispatchQueue.main.async { [weak self] in self?.stop() }
    }
  }

  // MARK: Connessione

  private func start(_ urlString: String, _ setup: String, _ listen: Bool) {
    stop()
    guard let url = URL(string: urlString) else {
      sendEvent("onClosed", ["code": -1, "reason": "Indirizzo non valido"])
      return
    }
    gen += 1
    let g = gen
    ended = false
    ready = false
    listenMic = listen
    dropAudio = false
    carry = []
    resPos = 0
    sentFrames = 0
    micBuffers = 0
    configRestarts = 0

    let delegate = LiveSocketDelegate { [weak self] code, reason in
      DispatchQueue.main.async { self?.finish(g, code: code, reason: reason) }
    }
    socketDelegate = delegate
    let session = URLSession(configuration: .default, delegate: delegate, delegateQueue: nil)
    urlSession = session
    let t = session.webSocketTask(with: url)
    t.maximumMessageSize = 16 * 1024 * 1024
    task = t
    t.resume()
    t.send(.string(setup)) { _ in }
    receive(g, t)
  }

  private func receive(_ g: Int, _ t: URLSessionWebSocketTask) {
    t.receive { [weak self] result in
      guard let self = self, g == self.gen else { return }
      switch result {
      case .failure(let err):
        // Lascia il tempo al delegate di riportare codice e motivo veri.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
          var status = ""
          if let http = t.response as? HTTPURLResponse { status = "HTTP \(http.statusCode) · " }
          self.finish(g, code: -1, reason: status + err.localizedDescription)
        }
      case .success(let msg):
        var data: Data?
        switch msg {
        case .string(let s): data = s.data(using: .utf8)
        case .data(let d): data = d
        @unknown default: break
        }
        if let data = data {
          DispatchQueue.main.async { self.handle(g, data) }
        }
        self.receive(g, t)
      }
    }
  }

  /// Chiude tutto e avvisa JS (una volta sola per sessione).
  private func finish(_ g: Int, code: Int, reason: String) {
    guard g == gen, !ended else { return }
    ended = true
    NSLog("[GeminiLive] chiusa: %d %@", code, reason)
    teardown()
    sendEvent("onClosed", ["code": code, "reason": reason])
  }

  private func stop() {
    gen += 1
    ended = true
    teardown()
  }

  private func teardown() {
    ready = false
    task?.cancel(with: .normalClosure, reason: nil)
    task = nil
    urlSession?.invalidateAndCancel()
    urlSession = nil
    socketDelegate = nil
    playGen += 1
    pending = 0
    stopEngine()
    carry = []
    resPos = 0
    sentFrames = 0
    micBuffers = 0
    configRestarts = 0
    audioRetries = 0
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  // MARK: Messaggi dal server

  private func handle(_ g: Int, _ data: Data) {
    guard g == gen, let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }

    let topKeys = obj.keys.sorted().joined(separator: ",")
    if let sc = obj["serverContent"] as? [String: Any] {
      let ks = sc.keys.sorted().filter { $0 != "modelTurn" }.joined(separator: ",")
      if !ks.isEmpty { NSLog("[GeminiLive] serverContent: %@", ks) }
    } else {
      NSLog("[GeminiLive] messaggio: %@", topKeys)
    }

    if obj["setupComplete"] != nil {
      NSLog("[GeminiLive] setup completato")
      ready = true
      startAudio(g)
      return
    }

    if let sc = obj["serverContent"] as? [String: Any] {
      if sc["interrupted"] as? Bool == true {
        dropAudio = false
        stopPlayback()
        sendEvent("onInterrupted", [:])
      }
      if let mt = sc["modelTurn"] as? [String: Any], let parts = mt["parts"] as? [[String: Any]] {
        for p in parts {
          if let inl = p["inlineData"] as? [String: Any], let b64 = inl["data"] as? String,
             let raw = Data(base64Encoded: b64) {
            play(raw)
          }
        }
      }
      if let it = sc["inputTranscription"] as? [String: Any], let text = it["text"] as? String, !text.isEmpty {
        NSLog("[GeminiLive] sentito: %@", text)
        sendEvent("onInputText", ["text": text])
      }
      if let ot = sc["outputTranscription"] as? [String: Any], let text = ot["text"] as? String, !text.isEmpty {
        sendEvent("onOutputText", ["text": text])
      }
      if sc["turnComplete"] as? Bool == true {
        dropAudio = false
        sendEvent("onTurnComplete", [:])
      }
    }

    if let tc = obj["toolCall"] as? [String: Any], let calls = tc["functionCalls"],
       let json = try? JSONSerialization.data(withJSONObject: calls),
       let text = String(data: json, encoding: .utf8) {
      sendEvent("onToolCall", ["calls": text])
    }

    if obj["goAway"] != nil { sendEvent("onGoAway", [:]) }
  }

  // MARK: Audio

  private var configObserver: NSObjectProtocol?
  private var configRestarts = 0
  private var audioRetries = 0

  /// iOS, appena cambia la rotta audio, può per un attimo non avere ancora un
  /// microfono pronto (formato a 0 Hz): si riprova dopo una breve pausa.
  private func retryAudio(_ g: Int, _ vp: Bool, _ announce: Bool, _ why: String) {
    guard g == gen, !ended else { return }
    if audioRetries >= 8 {
      finish(g, code: -1, reason: why)
      return
    }
    audioRetries += 1
    NSLog("[GeminiLive] audio non pronto (%@), riprovo (%d)", why, audioRetries)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
      guard let self = self, g == self.gen, !self.ended else { return }
      self.startAudio(g, voiceProcessing: vp, announce: announce)
    }
  }

  /// Spegne il motore audio (non il WebSocket).
  private func stopEngine() {
    if let o = configObserver {
      NotificationCenter.default.removeObserver(o)
      configObserver = nil
    }
    if let e = engine {
      if listenMic { e.inputNode.removeTap(onBus: 0) }
      player?.removeTap(onBus: 0)
      player?.stop()
      if e.isRunning { e.stop() }
    }
    engine = nil
    player = nil
    pending = 0
  }

  /// Avvia microfono e altoparlante. `voiceProcessing`: con la cancellazione
  /// dell'eco di iOS (si può interrompere parlando sopra); se il microfono
  /// non produce nulla si riprova senza (mezzo duplex).
  private func startAudio(_ g: Int, voiceProcessing: Bool = false, announce: Bool = true) {
    stopEngine()
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playAndRecord, mode: voiceProcessing ? .voiceChat : .default, options: [.defaultToSpeaker, .allowBluetooth])
      try session.setActive(true)
    } catch {
      retryAudio(g, voiceProcessing, announce, "Audio non disponibile")
      return
    }

    let eng = AVAudioEngine()
    // Solo ascolto: non si tocca nemmeno il nodo del microfono (resterebbe acceso).
    let input: AVAudioInputNode? = listenMic ? eng.inputNode : nil
    hasEchoCancellation = false
    if voiceProcessing, let input = input {
      do {
        try input.setVoiceProcessingEnabled(true)
        hasEchoCancellation = true
      } catch {
        NSLog("[GeminiLive] cancellazione eco non disponibile: %@", error.localizedDescription)
      }
    }

    let pl = AVAudioPlayerNode()
    eng.attach(pl)
    eng.connect(pl, to: eng.mainMixerNode, format: outFormat)

    // Senza microfono utilizzabile (es. simulatore) il formato ha frequenza 0
    // e installTap lancia un'eccezione che chiuderebbe l'app.
    let hw = input?.outputFormat(forBus: 0) ?? outFormat
    if let input = input {
      guard hw.sampleRate > 0, hw.channelCount > 0 else {
        retryAudio(g, voiceProcessing, announce, "Nessun microfono disponibile")
        return
      }
      input.installTap(onBus: 0, bufferSize: 4096, format: nil) { [weak self] buffer, _ in
        self?.onMic(buffer, g)
      }
    }
    pl.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self] buffer, _ in
      self?.reportOut(buffer)
    }

    eng.prepare()
    do {
      try eng.start()
    } catch {
      NSLog("[GeminiLive] avvio motore fallito: %@", error.localizedDescription)
      input?.removeTap(onBus: 0)
      pl.removeTap(onBus: 0)
      retryAudio(g, voiceProcessing, announce, "Microfono non disponibile")
      return
    }
    audioRetries = 0
    engine = eng
    player = pl
    let inputs = session.currentRoute.inputs.map { $0.portName }.joined(separator: ",")
    NSLog("[GeminiLive] audio avviato: eco=%d, formato %@, ingressi [%@], permesso mic=%d", hasEchoCancellation ? 1 : 0, hw.description, inputs, session.isInputAvailable ? 1 : 0)

    // iOS può riconfigurare l'audio (cambio di rotta/formato) fermando il motore: si riparte.
    configObserver = NotificationCenter.default.addObserver(
      forName: .AVAudioEngineConfigurationChange, object: eng, queue: .main
    ) { [weak self] _ in
      guard let self = self, g == self.gen, !self.ended, self.configRestarts < 4 else { return }
      self.configRestarts += 1
      NSLog("[GeminiLive] configurazione audio cambiata, riavvio (%d)", self.configRestarts)
      let vp = self.hasEchoCancellation
      // Pausa: la nuova rotta audio ha bisogno di un attimo per assestarsi.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
        guard let self = self, g == self.gen, !self.ended else { return }
        self.startAudio(g, voiceProcessing: vp, announce: false)
      }
    }

    if announce { sendEvent("onReady", [:]) }

    // Controllo: se dopo 2 secondi dal microfono non è arrivato niente, si riprova senza eco.
    let before = micBuffers
    DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
      guard let self = self, self.listenMic, g == self.gen, !self.ended, self.micBuffers == before else { return }
      NSLog("[GeminiLive] nessun audio dal microfono dopo 2s (eco=%d)", self.hasEchoCancellation ? 1 : 0)
      if voiceProcessing && self.hasEchoCancellation {
        self.startAudio(g, voiceProcessing: false, announce: false)
      } else {
        self.finish(g, code: -1, reason: "Il microfono non produce audio")
      }
    }
  }

  /// Microfono → PCM 16 kHz mono → server.
  private func onMic(_ buffer: AVAudioPCMBuffer, _ g: Int) {
    guard g == gen, ready, let t = task else { return }
    micBuffers += 1
    if micBuffers == 1 {
      NSLog("[GeminiLive] microfono: %@", buffer.format.description)
    }
    reportIn(buffer)
    // Senza cancellazione dell'eco l'assistente sentirebbe sé stesso: finché
    // parla il microfono resta muto (e non si può interrompere a voce).
    if !hasEchoCancellation && (pending > 0 || CACurrentMediaTime() < micMuteUntil) { return }

    let n = Int(buffer.frameLength)
    if n == 0 { return }
    // Mono: media dei canali (con la cancellazione dell'eco possono essere più d'uno).
    var mono = [Float](repeating: 0, count: n)
    let channels = Int(buffer.format.channelCount)
    if let fd = buffer.floatChannelData {
      for i in 0..<n {
        var sum: Float = 0
        for c in 0..<channels { sum += fd[c][i] }
        mono[i] = sum / Float(channels)
      }
    } else if let id = buffer.int16ChannelData {
      for i in 0..<n {
        var sum: Float = 0
        for c in 0..<channels { sum += Float(id[c][i]) / 32768.0 }
        mono[i] = sum / Float(channels)
      }
    } else {
      return
    }

    // Ricampiona a 16 kHz facendo la media dei campioni di ogni finestra.
    let step = buffer.format.sampleRate / 16000.0
    let arr = carry + mono
    var p = resPos
    var out = [Int16]()
    out.reserveCapacity(Int(Double(arr.count) / step) + 2)
    while p + step <= Double(arr.count) {
      let lo = Int(p)
      let hi = max(lo + 1, Int(p + step))
      var sum: Float = 0
      for i in lo..<min(hi, arr.count) { sum += arr[i] }
      let v = sum / Float(max(1, min(hi, arr.count) - lo))
      out.append(Int16(max(-1, min(1, v)) * 32767))
      p += step
    }
    let consumed = min(Int(p), arr.count)
    carry = Array(arr[consumed...])
    resPos = p - Double(consumed)
    if out.isEmpty { return }

    sentFrames += out.count
    let bytes = out.withUnsafeBufferPointer { Data(buffer: $0) }
    let json = "{\"realtimeInput\":{\"audio\":{\"data\":\"\(bytes.base64EncodedString())\",\"mimeType\":\"audio/pcm;rate=16000\"}}}"
    t.send(.string(json)) { err in
      if let err = err { NSLog("[GeminiLive] invio audio fallito: %@", err.localizedDescription) }
    }

    let now = CACurrentMediaTime()
    if now - lastDebugAt > 3 {
      lastDebugAt = now
      NSLog("[GeminiLive] audio inviato: %d campioni totali, volume %.3f", sentFrames, rms(buffer))
    }
  }

  /// Audio in arrivo (PCM 16 bit, 24 kHz) → riproduzione immediata.
  private func play(_ raw: Data) {
    guard !dropAudio, let pl = player, let eng = engine, eng.isRunning else { return }
    let n = raw.count / 2
    guard n > 0, let buf = AVAudioPCMBuffer(pcmFormat: outFormat, frameCapacity: AVAudioFrameCount(n)),
          let dst = buf.floatChannelData?[0] else { return }
    buf.frameLength = AVAudioFrameCount(n)
    raw.withUnsafeBytes { ptr in
      for i in 0..<n {
        let v = ptr.loadUnaligned(fromByteOffset: i * 2, as: Int16.self)
        dst[i] = Float(Int16(littleEndian: v)) / 32768.0
      }
    }
    let pg = playGen
    pending += 1
    if pending == 1 { sendEvent("onSpeaking", ["speaking": true]) }
    pl.scheduleBuffer(buf, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      DispatchQueue.main.async {
        guard let self = self, pg == self.playGen else { return }
        self.pending = max(0, self.pending - 1)
        if self.pending == 0 {
          // Piccola attesa: tra un pezzo di audio e il successivo può esserci un
          // vuoto di pochi millisecondi, che non è la fine del discorso.
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self = self, pg == self.playGen, self.pending == 0 else { return }
            self.micMuteUntil = CACurrentMediaTime() + 0.5
            self.sendEvent("onSpeaking", ["speaking": false])
          }
        }
      }
    }
    if !pl.isPlaying { pl.play() }
  }

  private func stopPlayback() {
    playGen += 1
    let wasSpeaking = pending > 0
    pending = 0
    player?.stop()
    if wasSpeaking { sendEvent("onSpeaking", ["speaking": false]) }
  }

  private func rms(_ buffer: AVAudioPCMBuffer) -> Double {
    guard let data = buffer.floatChannelData?[0] else { return 0 }
    let n = Int(buffer.frameLength)
    if n == 0 { return 0 }
    var sum: Float = 0
    for i in 0..<n { sum += data[i] * data[i] }
    return min(1, Double(sqrt(sum / Float(n))) * 7)
  }

  private func reportIn(_ buffer: AVAudioPCMBuffer) {
    let now = CACurrentMediaTime()
    guard now - lastInLevel > 0.06 else { return }
    lastInLevel = now
    sendEvent("onLevel", ["level": rms(buffer)])
  }

  private func reportOut(_ buffer: AVAudioPCMBuffer) {
    let now = CACurrentMediaTime()
    guard now - lastOutLevel > 0.06 else { return }
    lastOutLevel = now
    sendEvent("onOutLevel", ["level": rms(buffer)])
  }
}

private final class LiveSocketDelegate: NSObject, URLSessionWebSocketDelegate {
  let onClose: (Int, String) -> Void
  init(_ onClose: @escaping (Int, String) -> Void) { self.onClose = onClose }

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask,
                  didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
    onClose(closeCode.rawValue, reason.flatMap { String(data: $0, encoding: .utf8) } ?? "")
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let error = error else { return }
    var status = ""
    if let http = task.response as? HTTPURLResponse { status = "HTTP \(http.statusCode) · " }
    onClose(-1, status + error.localizedDescription)
  }
}
