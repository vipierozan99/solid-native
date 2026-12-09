// Stands in for `react-native/Libraries/Components/ToastAndroid/ToastAndroid` under vitest: records
// each toast's message.
export const toasts: string[] = [];
const show = (message: string): void => void toasts.push(message);
export default {
  SHORT: 0,
  LONG: 1,
  TOP: 0,
  BOTTOM: 1,
  CENTER: 2,
  show,
  showWithGravity: show,
  showWithGravityAndOffset: show,
};
