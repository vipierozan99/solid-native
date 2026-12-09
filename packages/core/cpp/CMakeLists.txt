# @vipierozan99/solid-native-core's C++ module, SolidCore, for Android (cpp/SolidCoreModule.h).
# Added to the app's native build by React Native's autolinking (react-native.config.js), after
# the codegen library for specs/ (react_codegen_SolidCoreSpec, made in core's Android build).
cmake_minimum_required(VERSION 3.13)
set(CMAKE_VERBOSE_MAKEFILE on)

file(GLOB solidcore_SRC CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)

add_library(solidcore OBJECT ${solidcore_SRC})

# The UI runtime: worklets' stable C++ API (worklets/Compat/StableApi.h), from its prefab
# package, which the app gets as a dependency of react-native-worklets.
find_package(react-native-worklets REQUIRED CONFIG)
# JNI, for text inputs: core's SolidTextInputs on the main thread.
find_package(fbjni REQUIRED CONFIG)

target_include_directories(solidcore PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})

target_link_libraries(solidcore
  jsi
  reactnative
  react_codegen_SolidCoreSpec
  react-native-worklets::worklets
  fbjni::fbjni
)

target_compile_reactnative_options(solidcore PRIVATE)
