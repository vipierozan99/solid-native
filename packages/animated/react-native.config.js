// Autolinking for the package's C++ module, SolidUI: a pure C++ TurboModule, set up like the
// renderer's (packages/renderer/react-native.config.js).
export default {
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
