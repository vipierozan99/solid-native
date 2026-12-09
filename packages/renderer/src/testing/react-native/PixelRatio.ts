// Stands in for `react-native/Libraries/Utilities/PixelRatio` under vitest, from the fake Dimensions.
import Dimensions from "./Dimensions";
const PixelRatio = {
  get: (): number => Dimensions.get("window").scale,
  getFontScale: (): number => Dimensions.get("window").fontScale,
  getPixelSizeForLayoutSize: (size: number): number => Math.round(size * PixelRatio.get()),
  roundToNearestPixel: (size: number): number => Math.round(size * PixelRatio.get()) / PixelRatio.get(),
};
export default PixelRatio;
