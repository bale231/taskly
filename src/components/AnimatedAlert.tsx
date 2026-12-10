import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import GlassSurface from "./GlassSurface";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";

type Alert = { type: "success" | "error" | "warning"; message: string };

interface AnimatedAlertProps {
  alert: Alert | null;
  onClose: () => void;
}

const SYMBOL: Record<Alert["type"], SFSymbol> = {
  success: "checkmark",
  error: "xmark",
  warning: "exclamationmark",
};

/**
 * Toast in alto, stile banner di notifica iOS: sfondo in blur, icona
 * colorata per tipo, auto-dismiss dopo 4s. Va tenuto sempre montato dal
 * chiamante (mai `{alert && <AnimatedAlert .../>}`): se un nuovo alert
 * arriva mentre uno è già visibile, questo componente anima prima l'uscita
 * di quello vecchio e poi l'entrata del nuovo, invece di sovrascrivere il
 * testo di scatto a metà animazione.
 */
export default function AnimatedAlert({ alert, onClose }: AnimatedAlertProps) {
  const insets = useSafeAreaInsets();
  const { tokens: t } = useTheme();
  const translateY = useRef(new Animated.Value(-200)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const [displayed, setDisplayed] = useState<Alert | null>(alert);
  // Il vero Liquid Glass (GlassSurface) resta visibile come "vetro vuoto"
  // finché è montato, anche a translateY/opacity 0 sul contenuto: durante
  // l'uscita va nascosto esplicitamente tramite la sua prop `visible`,
  // altrimenti un residuo di vetro senza contenuto resta incollato sotto la
  // dynamic island per la durata dell'animazione (e -100px non è comunque
  // sufficiente a portarlo del tutto fuori schermo su tutti i device).
  const [glassVisible, setGlassVisible] = useState(false);

  // Si chiude trascinandolo verso l'alto, come una notifica di iOS.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy < -6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => {
        translateY.setValue(g.dy < 0 ? g.dy : g.dy * 0.12);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy < -24 || g.vy < -0.6) {
          onCloseRef.current();
        } else {
          Animated.spring(translateY, { toValue: 0, friction: 8, tension: 90, useNativeDriver: true }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateY, { toValue: 0, friction: 8, tension: 90, useNativeDriver: true }).start();
      },
    })
  ).current;

  const animateOut = (onDone?: () => void) => {
    setGlassVisible(false);
    Animated.parallel([
      Animated.timing(translateY, { toValue: -200, duration: 250, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 250, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) onDone?.();
    });
  };

  const animateIn = () => {
    translateY.setValue(-200);
    opacity.setValue(0);
    setGlassVisible(true);
    Animated.spring(translateY, {
      toValue: 0,
      friction: 7,
      tension: 60,
      useNativeDriver: true,
    }).start();
    Animated.timing(opacity, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  };

  // Sincronizza `displayed` col prop `alert`: se non c'è nulla in vista lo
  // mostra subito, se c'è già un alert diverso lo fa prima uscire e solo
  // dopo mostra il nuovo, così un cambio rapido (es. attiva/disattiva
  // modalità modifica) non sovrascrive il testo senza animazione.
  useEffect(() => {
    if (!alert) {
      if (displayed) animateOut(() => setDisplayed(null));
      return;
    }
    if (!displayed) {
      setDisplayed(alert);
      animateIn();
    } else if (displayed.message !== alert.message || displayed.type !== alert.type) {
      animateOut(() => {
        setDisplayed(alert);
        animateIn();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert?.type, alert?.message]);

  // Auto-dismiss: riparte ogni volta che cambia l'alert effettivamente mostrato.
  useEffect(() => {
    if (!displayed) return;
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayed?.type, displayed?.message]);

  if (!displayed) return null;

  const color = displayed.type === "success" ? t.success : displayed.type === "error" ? t.danger : t.warning;

  return (
    <View
      style={{ position: "absolute", left: 0, right: 0, top: insets.top + 8, zIndex: 50, alignItems: "center", paddingHorizontal: 12 }}
      pointerEvents="box-none"
    >
      {/* Niente `opacity` su questo antenato del GlassSurface (solo
          `transform`): animarla disabiliterebbe il Liquid Glass in modo
          permanente. Il fade vero sta sul contenuto, che è un fratello. */}
      <Animated.View
        {...pan.panHandlers}
        style={{
          transform: [{ translateY }],
          width: "100%",
          maxWidth: 420,
          overflow: "hidden",
          borderRadius: 24,
          backgroundColor: t.dark ? "rgba(28,28,34,0.7)" : "rgba(255,255,255,0.62)",
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 10 },
          shadowOpacity: 0.18,
          shadowRadius: 18,
        }}
      >
        <GlassSurface
          style={StyleSheet.absoluteFill}
          visible={glassVisible}
          colorScheme={t.dark ? "dark" : "light"}
          tint={t.dark ? "dark" : "light"}
          intensity={90}
        />
        <Pressable onPress={onClose}>
          <Animated.View style={{ opacity, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 }}>
            <View
              style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: color + "26" }}
            >
              <SymbolView name={SYMBOL[displayed.type]} size={15} weight="heavy" tintColor={color} />
            </View>
            <Text style={{ flex: 1, fontFamily: FONT.extrabold, fontSize: 15, lineHeight: 20, color: t.ink }} numberOfLines={2}>
              {displayed.message}
            </Text>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </View>
  );
}
