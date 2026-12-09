#!/usr/bin/env bash
# Builds the C++ tests (packages/*/cpp/test/*_test.cpp) and runs them under UBSan. The tests use
# no React Native or Android types, so by default they run on this machine:
# - on Linux x86_64 with the Android NDK's clang (the toolchain the app builds with), as a static
#   x86_64 binary, which Linux runs as it is (UBSan traps: a failure is SIGILL, without the
#   runtime's message);
# - else with the host's C++ compiler (`c++`, with UBSan's runtime).
# --device builds for the connected device or emulator and runs there over adb, as the app does.
# Usage: scripts/test-cpp.sh [--device] [random seeds per randomized test, default 2000]
set -euo pipefail
cd "$(dirname "$0")/.."

device=false
if [ "${1:-}" = "--device" ]; then
  device=true
  shift
fi
seeds="${1:-2000}"

ndk_clang() {
  local sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
  local ndk="${ANDROID_NDK_HOME:-$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1)}"
  [ -d "$ndk" ] || { echo "No Android NDK found (set ANDROID_NDK_HOME)" >&2; exit 1; }
  echo "$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/$1-clang++"
}

flags=(-std=c++20 -O1 -g -Wall -Wextra -fsanitize=undefined -fno-sanitize=vptr)
if $device; then
  abi="$(adb shell getprop ro.product.cpu.abi | tr -d '\r')"
  case "$abi" in
    x86_64) cxx="$(ndk_clang x86_64-linux-android30)" ;;
    arm64-v8a) cxx="$(ndk_clang aarch64-linux-android30)" ;;
    *) echo "Unsupported device ABI: $abi" >&2; exit 1 ;;
  esac
  flags+=(-static-libstdc++)
elif [ "$(uname -sm)" = "Linux x86_64" ] && host_ndk="$(ndk_clang x86_64-linux-android30 2>/dev/null)" && [ -x "$host_ndk" ]; then
  cxx="$host_ndk"
  flags+=(-static -fsanitize-trap=undefined)
elif command -v c++ >/dev/null; then
  cxx=c++
else
  echo "No host C++ compiler: install one, or run on a device with --device" >&2
  exit 1
fi

out="$(mktemp -d)"
trap 'rm -r "$out"' EXIT

status=0
for test in packages/*/cpp/test/*_test.cpp; do
  name="$(basename "$test" .cpp)"
  echo "== $test"
  "$cxx" "${flags[@]}" "$test" -o "$out/$name"
  if $device; then
    adb push -q "$out/$name" "/data/local/tmp/$name" >/dev/null
    adb shell "/data/local/tmp/$name $seeds" || status=1
    adb shell rm -f "/data/local/tmp/$name"
  else
    "$out/$name" "$seeds" || status=1
  fi
done
exit $status
