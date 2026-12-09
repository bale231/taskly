import { ActionSheetIOS, Alert, Platform } from "react-native";

/**
 * Conferma di un'azione distruttiva con l'action sheet nativo di iOS
 * (messaggio, voce rossa, "Annulla"); su Android un Alert. Restituisce true
 * se l'utente conferma.
 */
export function confirmDestructive({
  message,
  confirmLabel,
  dark,
}: {
  message: string;
  confirmLabel: string;
  dark?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          message,
          options: [confirmLabel, "Annulla"],
          destructiveButtonIndex: 0,
          cancelButtonIndex: 1,
          userInterfaceStyle: dark ? "dark" : "light",
        },
        (index) => resolve(index === 0)
      );
      return;
    }
    Alert.alert("Conferma", message, [
      { text: "Annulla", style: "cancel", onPress: () => resolve(false) },
      { text: confirmLabel, style: "destructive", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}
