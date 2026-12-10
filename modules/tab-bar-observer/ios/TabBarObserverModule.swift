import ExpoModulesCore
import UIKit

/// Ticker NSObject: CADisplayLink vuole un target Objective-C.
private final class Ticker: NSObject {
  var onTick: (() -> Void)?
  @objc func tick() { onTick?() }
}

/// Osserva la barra a schede nativa (Liquid Glass) e dice a JS di quanto è
/// "estesa": iOS non espone un evento per la minimizzazione allo scroll,
/// quindi si legge la geometria della barra a ogni frame.
public class TabBarObserverModule: Module {
  private var link: CADisplayLink?
  private let ticker = Ticker()
  private var lastSignature = ""
  private var lastSent: Double = -1

  public func definition() -> ModuleDefinition {
    Name("TabBarObserver")
    Events("onMinimizedChange")

    Function("start") {
      DispatchQueue.main.async { [weak self] in self?.startLink() }
    }
    Function("isMinimized") { () -> Bool in self.lastMinimized ?? false }
    Function("stop") {
      DispatchQueue.main.async { [weak self] in self?.stopLink() }
    }
    // Posizioni reali (coordinate finestra) dei pulsanti a destra dell'intestazione
    // nativa, dal più a destra: [[x, y, w, h], ...]. Servono alla guida per
    // evidenziare il pulsante giusto invece di stimarne la posizione.
    // Posizione reale di una vista React (per tag) in coordinate finestra,
    // letta da UIKit: measureInWindow sbaglia di ~270pt con il titolo grande
    // nativo e il contentInset automatico. [x, y, w, h] oppure nil.
    Function("viewFrameInWindow") { (tag: Int) -> [Double]? in
      var out: [Double]? = nil
      DispatchQueue.main.sync {
        guard let v = self.appContext?.findView(withTag: tag, ofType: UIView.self), let w = v.window else { return }
        let f = v.convert(v.bounds, to: w)
        out = [Double(f.minX), Double(f.minY), Double(f.width), Double(f.height)]
      }
      return out
    }
    Function("headerButtonFrames") { () -> [[Double]] in
      var out: [[Double]] = []
      DispatchQueue.main.sync { out = self.collectHeaderButtonFrames() }
      return out
    }
    // React Native limita scrollTo a offset >= 0: con l'intestazione nativa
    // (titolo grande) la cima vera sta sotto lo 0 e da JS non ci si arriva.
    Function("scrollToTop") {
      DispatchQueue.main.async { [weak self] in self?.scrollFrontScrollViewToTop() }
    }
  }

  private func keyWindow() -> UIWindow? {
    for scene in UIApplication.shared.connectedScenes {
      guard let ws = scene as? UIWindowScene else { continue }
      if let w = ws.windows.first(where: { $0.isKeyWindow }) { return w }
    }
    return nil
  }

  private func visibleNavBar(in root: UIView) -> UINavigationBar? {
    var found: UINavigationBar?
    func visit(_ v: UIView) {
      if v.isHidden || v.alpha < 0.01 { return }
      if let nb = v as? UINavigationBar, nb.window != nil {
        let f = nb.convert(nb.bounds, to: root)
        if f.width > root.bounds.width * 0.8 && f.minY < root.bounds.height * 0.3 { found = nb }
      }
      for c in v.subviews { visit(c) }
    }
    visit(root)
    return found
  }

  private func collectHeaderButtonFrames() -> [[Double]] {
    guard let root = keyWindow(), let bar = visibleNavBar(in: root) else { return [] }
    var frames: [CGRect] = []
    func visit(_ v: UIView) {
      if v.isHidden || v.alpha < 0.01 { return }
      let name = String(describing: type(of: v))
      if name.contains("ButtonBarButton") {
        let f = v.convert(v.bounds, to: root)
        if f.width > 20 && f.height > 20 { frames.append(f); return }
      }
      for c in v.subviews { visit(c) }
    }
    visit(bar)
    return frames
      .filter { $0.midX > root.bounds.width * 0.4 }
      .sorted { $0.minX > $1.minX }
      .map { [Double($0.midX - 22), Double($0.midY - 22), 44.0, 44.0] }
  }

  /// Porta in cima (titolo grande compreso) lo scroll verticale in primo piano.
  private func scrollFrontScrollViewToTop() {
    var window: UIWindow?
    for scene in UIApplication.shared.connectedScenes {
      guard let ws = scene as? UIWindowScene else { continue }
      if let w = ws.windows.first(where: { $0.isKeyWindow }) { window = w; break }
    }
    guard let root = window else { return }
    var best: UIScrollView?
    func visit(_ v: UIView) {
      if v.isHidden || v.alpha < 0.01 { return }
      if let sv = v as? UIScrollView {
        let f = sv.convert(sv.bounds, to: root)
        let vertical = sv.contentSize.width <= sv.bounds.width + 1 && sv.contentSize.height > sv.bounds.height
        if vertical && f.width >= root.bounds.width * 0.8 && f.height >= root.bounds.height * 0.5 { best = sv }
      }
      for c in v.subviews { visit(c) }
    }
    visit(root)
    guard let sv = best else { return }
    let target = CGPoint(x: -sv.adjustedContentInset.left, y: -sv.adjustedContentInset.top)
    sv.setContentOffset(target, animated: true)
  }

  private func startLink() {
    guard link == nil else { return }
    ticker.onTick = { [weak self] in self?.tick() }
    let l = CADisplayLink(target: ticker, selector: #selector(Ticker.tick))
    l.add(to: .main, forMode: .common)
    link = l
  }

  private func stopLink() {
    link?.invalidate()
    link = nil
  }

  private func findTabBarController(_ vc: UIViewController?) -> UITabBarController? {
    guard let vc else { return nil }
    if let tbc = vc as? UITabBarController { return tbc }
    for child in vc.children {
      if let found = findTabBarController(child) { return found }
    }
    return findTabBarController(vc.presentedViewController)
  }

  private func rootViewController() -> UIViewController? {
    for scene in UIApplication.shared.connectedScenes {
      guard let ws = scene as? UIWindowScene else { continue }
      if let w = ws.windows.first(where: { $0.isKeyWindow }) ?? ws.windows.first {
        return w.rootViewController
      }
    }
    return nil
  }

  /// La "lente" del Liquid Glass sotto la scheda selezionata è un rettangolo
  /// largo quando il menù è esteso e un cerchio quando è ristretto.
  private func findLens(_ v: UIView) -> UIView? {
    if String(describing: type(of: v)) == "_UILiquidLensView" { return v }
    for s in v.subviews {
      if let found = findLens(s) { return found }
    }
    return nil
  }

  private func findItemPlatter(_ v: UIView) -> UIView? {
    if String(describing: type(of: v)) == "_UITabBarItemPlatterView" { return v }
    for s in v.subviews {
      if let found = findItemPlatter(s) { return found }
    }
    return nil
  }

  /// Cerca la UITabBar nella gerarchia delle view (RNScreens non sempre
  /// aggancia il suo UITabBarController come figlio del controller radice).
  private func findTabBar(_ v: UIView) -> UITabBar? {
    if let bar = v as? UITabBar { return bar }
    for s in v.subviews {
      if let found = findTabBar(s) { return found }
    }
    return nil
  }

  private func currentTabBar() -> UITabBar? {
    if let tbc = findTabBarController(rootViewController()) { return tbc.tabBar }
    for scene in UIApplication.shared.connectedScenes {
      guard let ws = scene as? UIWindowScene else { continue }
      for w in ws.windows {
        if let bar = findTabBar(w) { return bar }
      }
    }
    return nil
  }

  private var lastMinimized: Bool?

  private func tick() {
    guard let bar = currentTabBar(),
          let platter = findItemPlatter(bar),
          let lens = findLens(platter) else { return }
    let f = (lens.layer.presentation() ?? lens.layer).bounds
    guard f.width > 1, f.height > 1 else { return }
    let minimized = f.width <= f.height * 1.15
    if minimized != lastMinimized {
      lastMinimized = minimized
      sendEvent("onMinimizedChange", ["minimized": minimized])
    }
  }
}
