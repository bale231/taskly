import { Host, Toggle } from "@expo/ui/swift-ui";
import { disabled as disabledModifier } from "@expo/ui/swift-ui/modifiers";
import { useTheme } from "../context/ThemeContext";

/**
 * Interruttore SwiftUI nativo. Il `Switch` di React Native su iOS 26 viene
 * misurato con la vecchia dimensione ma disegnato col nuovo Liquid Glass:
 * risulta più largo e fuori asse. Qui la dimensione la dà SwiftUI stesso.
 */
export default function NativeSwitch({
  value,
  onValueChange,
  disabled,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const { tokens: t } = useTheme();
  return (
    <Host matchContents colorScheme={t.dark ? "dark" : "light"}>
      <Toggle isOn={value} onIsOnChange={onValueChange} modifiers={disabled ? [disabledModifier(true)] : undefined} />
    </Host>
  );
}
