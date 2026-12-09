# @vipierozan99/solid-native-animated's C++ module, SolidUI, for Android. Added to the app's native build by
# React Native's autolinking (react-native.config.js), after the codegen library for specs/.
cmake_minimum_required(VERSION 3.13)
set(CMAKE_VERBOSE_MAKEFILE on)

file(GLOB solidui_SRC CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)

add_library(solidui OBJECT ${solidui_SRC})

target_include_directories(solidui PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})

# The renderer's C++ module, for its mount pipeline (MountPipeline.h), which layout transitions
# are a stage of. Autolinking builds both in the app's one CMake project.
target_link_libraries(solidui
  jsi
  reactnative
  solidnative
  react_codegen_SolidUISpec
)

target_compile_reactnative_options(solidui PRIVATE)
