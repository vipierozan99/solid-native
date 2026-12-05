# Copyright (c) Meta Platforms, Inc. and affiliates.
#
# This source code is licensed under the MIT license found in the
# LICENSE file in the root directory of this source tree.

# Copied from react-native/ReactAndroid/cmake-utils/default-app-setup (RN 0.88.1), plus folly flags and the
# example's own C++ modules (SolidBench, SolidUISpike) at the end. The renderer's C++ module is
# autolinked (packages/renderer/react-native.config.cjs), not listed here. With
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

# The M3 spike logs to logcat directly.
target_link_libraries(${CMAKE_PROJECT_NAME} log)
