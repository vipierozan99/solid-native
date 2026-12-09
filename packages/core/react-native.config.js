// ESM .js, not .cjs: Expo's autolinking reads only react-native.config.js or .ts; RN's CLI
// loads either.
// Autolinking for core's Android library (android/): SolidTextInputs, which the UI runtime
// calls to write text inputs on the main thread (docs/textinput.md). A plain library: no
// codegen, no C++. iOS has no counterpart yet.
export default {
  dependency: {
    platforms: {
      android: {
        sourceDir: "android",
        packageImportPath: "import dev.solidnative.core.SolidCorePackage;",
        packageInstance: "new SolidCorePackage()",
      },
      ios: null,
    },
  },
};
