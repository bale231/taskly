import MaskedView from "@react-native-masked-view/masked-view";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../context/ThemeContext";

/**
 * Sfumatura sfocata FISSA sul fondo della schermata, sotto la barra "Aggiungi
 * una ToDo": le righe che scorrono dietro non si vedono "tagliate" dal vetro.
 * Un solo blur sfumato in alto da una maschera (niente linee nette). Non si
 * anima: la barra non si restringe, quindi resta sempre accesa.
 */
export default function BottomFade({ height = 112 }: { height?: number }) {
  const { tokens: t } = useTheme();
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height }}>
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <LinearGradient
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.85)", "rgba(0,0,0,1)"]}
            locations={[0, 0.4, 0.75]}
            style={StyleSheet.absoluteFill}
          />
        }
      >
        <BlurView intensity={100} tint={t.dark ? "systemThinMaterialDark" : "systemThinMaterialLight"} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={[`${t.bg}00`, `${t.bg}66`]} style={StyleSheet.absoluteFill} />
      </MaskedView>
    </View>
  );
}
