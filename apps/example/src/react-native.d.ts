// RN publishes no types for deep imports; the app deep-imports so React stays out of the bundle.
declare module "react-native/Libraries/Utilities/BackHandler" {
  const BackHandler: {
    /** Return true to keep the press; false hands it to the next handler, then the activity. */
    addEventListener(event: "hardwareBackPress", handler: () => boolean): { remove(): void };
  };
  export default BackHandler;
}
