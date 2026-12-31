import ExpoModulesCore
import SwiftUI

/// Liquid Glass con la forma dell'isoletta in fondo allo schermo.
///
/// Il vetro di expo-glass-effect usa gli angoli "continui" di UIKit, che in
/// un'isoletta bassa vengono schiacciati: in diagonale finisce quasi contro il
/// bordo dello schermo. Qui gli angoli sono archi di cerchio esatti, quindi
/// restano paralleli alla curva del telefono. Il raggio dello schermo lo chiede
/// al sistema, quindi si adatta da solo a ogni iPhone.
public class IslandGlassModule: Module {
  public func definition() -> ModuleDefinition {
    Name("IslandGlass")

    View(IslandGlassView.self) {
      Prop("maxRadius") { (view, radius: Double) in view.model.maxRadius = radius }
      Prop("screenGap") { (view, gap: Double) in view.model.gap = gap }
      Prop("atScreenEdge") { (view, atEdge: Bool) in view.model.atScreenEdge = atEdge }
      Prop("tint") { (view, color: UIColor?) in view.model.tint = color }
      Prop("dark") { (view, dark: Bool) in view.setDark(dark) }
    }
  }
}

final class IslandModel: ObservableObject {
  /// Raggio degli angoli in alto, e anche in basso quando non tocca il bordo.
  @Published var maxRadius: Double = 0
  /// Distanza dell'isoletta dal bordo dello schermo.
  @Published var gap: Double = 0
  /// Falso con la tastiera aperta: l'isoletta è lontana dal bordo.
  @Published var atScreenEdge = true
  /// Raggio degli angoli dello schermo; 0 sugli schermi squadrati.
  @Published var screenRadius: Double = 0
  @Published var tint: UIColor?
}

struct IslandShape: View {
  @ObservedObject var model: IslandModel

  private func shape(height: Double) -> UnevenRoundedRectangle {
    // In basso concentrico allo schermo; altrimenti tondo come in alto.
    let concentric = model.screenRadius - model.gap
    let bottom = min(model.atScreenEdge && concentric > 0 ? concentric : model.maxRadius, height)
    // La somma dei due raggi non può superare l'altezza.
    let top = max(0, min(model.maxRadius, height - bottom))
    return UnevenRoundedRectangle(
      topLeadingRadius: top,
      bottomLeadingRadius: bottom,
      bottomTrailingRadius: bottom,
      topTrailingRadius: top,
      style: .circular
    )
  }

  var body: some View {
    GeometryReader { area in
      if #available(iOS 26.0, *) {
        Color.clear.glassEffect(
          .regular.tint(model.tint.map { Color(uiColor: $0) }),
          in: shape(height: area.size.height))
      } else {
        Color.clear.background(.regularMaterial, in: shape(height: area.size.height))
      }
    }
  }
}

final class IslandGlassView: ExpoView {
  let model = IslandModel()
  private lazy var host = UIHostingController(rootView: IslandShape(model: model))

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    // Senza questo SwiftUI si tiene sopra la fascia dei gesti e l'isoletta,
    // che ci sta dentro, verrebbe accorciata in basso.
    host.safeAreaRegions = []
    host.view.backgroundColor = .clear
    host.view.isUserInteractionEnabled = false
    addSubview(host.view)
  }

  func setDark(_ dark: Bool) {
    host.overrideUserInterfaceStyle = dark ? .dark : .light
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    host.view.frame = bounds
    readScreenRadius()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    readScreenRadius()
  }

  /// Una vista grande quanto la finestra, con gli angoli "concentrici al
  /// contenitore": il raggio che il sistema le assegna è quello dello schermo.
  private func readScreenRadius() {
    guard #available(iOS 26.0, *), let window else { return }
    let probe = UIView(frame: window.bounds)
    probe.isUserInteractionEnabled = false
    probe.cornerConfiguration = .corners(radius: .containerConcentric())
    window.addSubview(probe)
    probe.layoutIfNeeded()
    let radius = Double(probe.effectiveRadius(corner: .bottomLeft))
    probe.removeFromSuperview()
    if radius != model.screenRadius {
      NSLog("[IslandGlass] raggio dello schermo: %.1f", radius)
      // Fuori dal giro di layout in corso: SwiftUI non vuole modifiche qui dentro.
      DispatchQueue.main.async { [model] in model.screenRadius = radius }
    }
  }
}
