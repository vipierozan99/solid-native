# Copyright (c) Meta Platforms, Inc. and affiliates.
#
# This source code is licensed under the MIT license found in the
# LICENSE file in the root directory of this source tree.

# Copied from react-native/ReactAndroid/cmake-utils/default-app-setup (RN 0.88.1), plus folly flags and the renderer's C++ at the end. With
# its own OnLoad.cpp here, ReactNative-application.cmake builds every .cpp in this folder.
#
# If you wish to customize it (because you want to manually link a C++ library or pass a custom
# compilation flag) you can:
#
# 1. Copy this CMake file inside the `android/app/src/main/jni` folder of your project
# 2. Copy the OnLoad.cpp (in this same folder) file inside the same folder as above.
# 3. Extend your `android/app/build.gradle` as follows
#
# android {
#    // Other config here...
#    externalNativeBuild {
#        cmake {
#            path "src/main/jni/CMakeLists.txt"
#        }
#    }
# }

cmake_minimum_required(VERSION 3.13)

# Define the library name here.
project(appmodules)

# This file includes all the necessary to let you build your application with the New Architecture.
include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)

# solid-native: SolidBench.cpp passes folly::dynamic to libreactnative, so it must see folly with
# the same flags RN was built with; the default setup only applies them to autolinked libraries.
target_compile_options(${CMAKE_PROJECT_NAME} PRIVATE ${folly_FLAGS})

# solid-native: the renderer's C++ (packages/renderer/cpp), built into the app until the renderer
# is an autolinked library (architecture §13, M6).
set(SOLID_NATIVE_CPP ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../../../packages/renderer/cpp)
file(GLOB solid_native_SRC CONFIGURE_DEPENDS ${SOLID_NATIVE_CPP}/*.cpp)
target_sources(${CMAKE_PROJECT_NAME} PRIVATE ${solid_native_SRC})
target_include_directories(${CMAKE_PROJECT_NAME} PRIVATE ${SOLID_NATIVE_CPP})
# The M3 spike logs to logcat directly.
target_link_libraries(${CMAKE_PROJECT_NAME} log)
