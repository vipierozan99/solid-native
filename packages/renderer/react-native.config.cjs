// Autolinking for the renderer's C++ module, SolidNative: a pure C++ TurboModule, no Java or
// Objective-C module of its own.
//
// Android: React Native's Gradle plugin runs codegen for specs/ (package.json codegenConfig),
// adds cpp/CMakeLists.txt to the app's native build, and registers the module by its
// header's class (SolidNativeModule::kModuleName).
// iOS: the podspec at the package root builds cpp/ and ios/; codegen's modulesProvider maps
// the module's name to ios/SolidNativeModuleProvider.
module.exports = {
  dependency: {
    platforms: {
      android: {
        sourceDir: "cpp",
        cxxModuleCMakeListsPath: "CMakeLists.txt",
        cxxModuleCMakeListsModuleName: "solidnative",
        cxxModuleHeaderName: "SolidNativeModule",
      },
    },
  },
};
