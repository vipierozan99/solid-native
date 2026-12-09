// Stands in for `react-native/Libraries/Alert/Alert` under vitest: records each alert, open until a
// test presses one of its buttons (`pressAlertButton` in @vipierozan99/solid-native-testing).
export interface AlertButton {
  text?: string;
  onPress?: (value?: string) => void;
  style?: "default" | "cancel" | "destructive";
}
export interface ShownAlert {
  title: string;
  message?: string;
  buttons: AlertButton[];
  options?: { cancelable?: boolean; onDismiss?: () => void };
}
/** Alerts shown and not yet answered, oldest first. */
export const alerts: ShownAlert[] = [];

export function resetAlerts(): void {
  alerts.length = 0;
}

/** Presses the button labelled `text` in the latest alert (Android's default button is "OK"). */
export function pressAlertButton(text: string): void {
  const alert = alerts.at(-1);
  if (!alert) throw new Error(`pressAlertButton("${text}"): no alert is showing.`);
  const buttons = alert.buttons.length > 0 ? alert.buttons : [{ text: "OK" }];
  const button = buttons.find((b) => b.text === text);
  if (!button) {
    throw new Error(`pressAlertButton("${text}"): the alert "${alert.title}" has ${buttons.map((b) => `"${b.text}"`).join(", ")}.`);
  }
  alerts.pop();
  button.onPress?.();
}

/** Dismisses the latest alert as tapping outside it does, when it's `cancelable`. */
export function dismissAlert(): void {
  const alert = alerts.pop();
  if (!alert) throw new Error("dismissAlert(): no alert is showing.");
  alert.options?.onDismiss?.();
}

export default {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: ShownAlert["options"]): void {
    alerts.push({ title, message, buttons: buttons ?? [], options });
  },
  prompt(): void {
    throw new Error("Alert.prompt is iOS only.");
  },
};
