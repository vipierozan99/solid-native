// Autolinking for the package's native code.
//
// Android: android/ is a library (SolidView's view manager, and codegen for specs/: the SolidUI
// module's spec and SolidView's component); the C++ module, SolidUI, is built from cpp/ with the
// app's native build and registered by its header's class. SolidView's descriptor is registered
// by codegen's name for it.
// iOS: the podspec at the package root builds cpp/ and ios/.
export default {
  dependency: {
    platforms: {
      android: {
        sourceDir: "android",
        packageImportPath: "import dev.solidnative.animated.SolidUIPackage;",
        packageInstance: "new SolidUIPackage()",
        componentDescriptors: ["SolidViewComponentDescriptor"],
        cxxModuleCMakeListsPath: "../cpp/CMakeLists.txt",
        cxxModuleCMakeListsModuleName: "solidui",
        cxxModuleHeaderName: "SolidUIModule",
      },
    },
  },
};
// ESM .js, not .cjs: Expo's autolinking reads only react-native.config.js or .ts; RN's CLI
// loads either.
