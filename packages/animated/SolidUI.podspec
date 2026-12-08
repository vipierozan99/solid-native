# @vipierozan99/solid-native-animated's C++ module, SolidUI, for iOS: cpp/ (shared with Android) and the
# Objective-C++ provider codegen's modulesProvider points at (package.json codegenConfig).
# Autolinked: `pod install` finds this podspec at the package root.
require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "SolidUI"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/vipierozan99/solid-native"
  s.license      = "MIT"
  s.authors      = "Solid Native contributors"
  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/vipierozan99/solid-native.git", :tag => s.version.to_s }

  s.source_files = "cpp/**/*.{h,cpp}", "ios/**/*.{h,mm}"

  # Codegen's spec header, TurboModule, JSI, and React-Fabric, which ships the AnimationBackend.
  install_modules_dependencies(s)
  # The UI runtime, for UI-thread events (worklets/Compat/StableApi.h). Unbuilt, like the rest.
  s.dependency "RNWorklets"
end
