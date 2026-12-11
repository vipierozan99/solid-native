// ESM .js, not .cjs: Expo's autolinking reads only react-native.config.js or .ts; RN's CLI
// loads either.
// Autolinking for core's native side:
// - its Android library (android/): SolidCorePackage, the text input (SolidEditText) and
//   SolidTextInputs, which the UI runtime calls on the main thread (docs/textinput.md);
// - its C++ module, SolidCore (cpp/, paths relative to sourceDir): the UI-thread layer's applier
//   (docs/architecture.md §6). Codegen for its spec (specs/) runs in core's Android build; the app
//   adds both CMake projects and registers the module by its header's class.
// iOS has no counterpart yet.
export default {
  dependency: {
    platforms: {
      android: {
        sourceDir: "android",
        packageImportPath: "import dev.solidnative.core.SolidCorePackage;",
        packageInstance: "new SolidCorePackage()",
        cxxModuleCMakeListsPath: "../cpp/CMakeLists.txt",
        cxxModuleCMakeListsModuleName: "solidcore",
        cxxModuleHeaderName: "SolidCoreModule",
      },
      ios: null,
    },
  },
};
