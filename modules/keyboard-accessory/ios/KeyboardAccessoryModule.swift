import ExpoModulesCore
import UIKit

/// Target Objective-C per il pulsante della barra.
private final class DismissTarget: NSObject {
  @objc func dismiss() {
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
  }
}

/// Mette su OGNI campo di testo dell'app (React Native, modali, barra di
/// ricerca nativa) una UIToolbar come inputAccessoryView con il tasto di
/// sistema «tastiera + freccetta» per chiuderla. È la barra nativa di UIKit:
/// su iOS 26 il pulsante è un Liquid Glass fluttuante sopra la tastiera.
public class KeyboardAccessoryModule: Module {
  private static var installed = false
  private static let target = DismissTarget()

  public func definition() -> ModuleDefinition {
    Name("KeyboardAccessory")

    Function("install") {
      DispatchQueue.main.async { Self.install() }
    }
  }

  private static func install() {
    if installed { return }
    installed = true
    let nc = NotificationCenter.default
    nc.addObserver(forName: UITextField.textDidBeginEditingNotification, object: nil, queue: .main) { n in
      guard let f = n.object as? UITextField else { return }
      attach(to: f)
    }
    nc.addObserver(forName: UITextView.textDidBeginEditingNotification, object: nil, queue: .main) { n in
      guard let v = n.object as? UITextView else { return }
      attach(to: v)
    }
  }

  private static func makeToolbar() -> UIToolbar {
    let bar = UIToolbar(frame: CGRect(x: 0, y: 0, width: UIScreen.main.bounds.width, height: 50))
    bar.autoresizingMask = .flexibleWidth
    let clear = UIToolbarAppearance()
    clear.configureWithTransparentBackground()
    bar.standardAppearance = clear
    bar.scrollEdgeAppearance = clear
    bar.compactAppearance = clear
    bar.compactScrollEdgeAppearance = clear
    let item = UIBarButtonItem(
      image: UIImage(systemName: "keyboard.chevron.compact.down"),
      style: .plain,
      target: target,
      action: #selector(DismissTarget.dismiss)
    )
    item.accessibilityLabel = "Chiudi la tastiera"
    let space = UIBarButtonItem(barButtonSystemItem: .flexibleSpace, target: nil, action: nil)
    bar.items = [space, item]
    bar.sizeToFit()
    return bar
  }

  private static func attach(to field: UITextField) {
    if field.inputAccessoryView != nil { return }
    field.inputAccessoryView = makeToolbar()
    field.reloadInputViews()
  }

  private static func attach(to view: UITextView) {
    if view.inputAccessoryView != nil { return }
    view.inputAccessoryView = makeToolbar()
    view.reloadInputViews()
  }
}
