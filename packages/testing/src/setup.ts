// The setup file @solid-native/testing/vitest adds: a fake gesture handler module (core's
// ScrollView, Text and Pressable make gestures), and cleanup after each test.
import { resetErrorHalt } from "solid-js";
import { afterEach, vi } from "vitest";
import { resetDevWarnings } from "@solid-native/renderer";
import { FakeGestureHandler } from "@solid-native/gestures/testing";
import { _setAnimated, cleanup } from "./index";

new FakeGestureHandler().install();

// waitFor and longPress advance Vitest's fake timers when a test uses them.
(globalThis as { __solidNativeVi?: unknown }).__solidNativeVi = vi;

// @solid-native/animated, if the app has it: render runs its UI graph in the test.
try {
  _setAnimated(await import("@solid-native/animated/testing"));
} catch {
  _setAnimated(null);
}

afterEach(() => {
  cleanup();
  // An error that escapes every boundary halts Solid's reactivity for good: a test expecting
  // `render` to throw would halt the tests after it.
  resetErrorHalt();
  // Each test sees the warnings it causes, even ones an earlier test caused.
  resetDevWarnings();
});
