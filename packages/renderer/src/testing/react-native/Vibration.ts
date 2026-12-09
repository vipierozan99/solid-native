// Stands in for `react-native/Libraries/Vibration/Vibration` under vitest: records each call.
export const vibrations: (number | number[] | undefined)[] = [];
export default {
  vibrate: (pattern?: number | number[], _repeat?: boolean): void => void vibrations.push(pattern),
  cancel: (): void => {},
};
