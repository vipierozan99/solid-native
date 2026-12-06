#!/usr/bin/env bash
# Builds the C++ tests (packages/*/cpp/test/*_test.cpp) with the Android NDK and runs them on the
# connected device or emulator over adb: the NDK is the C++ toolchain every developer here has.
# Usage: scripts/test-cpp.sh [random seeds per randomized test, default 2000]
set -euo pipefail
cd "$(dirname "$0")/.."

sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
ndk="${ANDROID_NDK_HOME:-$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1)}"
[ -d "$ndk" ] || { echo "No Android NDK found (set ANDROID_NDK_HOME)" >&2; exit 1; }
abi="$(adb shell getprop ro.product.cpu.abi | tr -d '\r')"
case "$abi" in
  x86_64) target=x86_64-linux-android ;;
  arm64-v8a) target=aarch64-linux-android ;;
  *) echo "Unsupported device ABI: $abi" >&2; exit 1 ;;
esac
cxx="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/${target}30-clang++"
out="$(mktemp -d)"
trap 'rm -r "$out"' EXIT

status=0
for test in packages/*/cpp/test/*_test.cpp; do
  name="$(basename "$test" .cpp)"
  echo "== $test"
  "$cxx" -std=c++20 -O1 -g -Wall -Wextra -fsanitize=undefined -fno-sanitize=vptr -static-libstdc++ "$test" -o "$out/$name"
  adb push -q "$out/$name" "/data/local/tmp/$name" >/dev/null
  adb shell "/data/local/tmp/$name ${1:-2000}" || status=1
  adb shell rm -f "/data/local/tmp/$name"
done
exit $status
