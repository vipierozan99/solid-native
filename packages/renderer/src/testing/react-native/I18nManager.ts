// Stands in for `react-native/Libraries/ReactNative/I18nManager` under vitest: left to right.
export default {
  isRTL: false,
  doLeftAndRightSwapInRTL: true,
  getConstants: () => ({ isRTL: false, doLeftAndRightSwapInRTL: true, localeIdentifier: "en_US" }),
  allowRTL: (): void => {},
  forceRTL: (): void => {},
  swapLeftAndRightInRTL: (): void => {},
};
