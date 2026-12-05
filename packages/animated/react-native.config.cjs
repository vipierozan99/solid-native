// Autolinking for the package's C++ module, SolidUI: a pure C++ TurboModule, set up like the
// renderer's (packages/renderer/react-native.config.cjs).
module.exports = {
  dependency: {
    platforms: {
      android: {
        sourceDir: "cpp",
        cxxModuleCMakeListsPath: "CMakeLists.txt",
        cxxModuleCMakeListsModuleName: "solidui",
        cxxModuleHeaderName: "SolidUIModule",
      },
    },
  },
};
