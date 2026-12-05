# The renderer's C++ module, SolidNative, for Android. Not built on its own: React Native's
# autolinking adds this folder to the app's native build (react-native.config.cjs), after the
# codegen library for specs/ (react_codegen_SolidNativeSpec), and links `solidnative` into the
# app with RN's compile flags (folly's among them).
cmake_minimum_required(VERSION 3.13)
set(CMAKE_VERBOSE_MAKEFILE on)

file(GLOB solidnative_SRC CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)

add_library(solidnative OBJECT ${solidnative_SRC})

target_include_directories(solidnative PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})

target_link_libraries(solidnative
  jsi
  reactnative
  react_codegen_SolidNativeSpec
)

target_compile_reactnative_options(solidnative PRIVATE)
