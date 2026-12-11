// The setup file @vipierozan99/solid-native-testing/vitest adds: a fake gesture handler module (core's
// ScrollView, Text and Pressable make gestures), and cleanup after each test.
import { OBSERVE, resetErrorHalt, type DiagnosticCapture } from "solid-js";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { resetDevWarnings } from "@vipierozan99/solid-native-renderer";
import { resetNativeStubs } from "@vipierozan99/solid-native-renderer/testing";
import { installStateAccess } from "@vipierozan99/solid-native-renderer/state-access";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import { resetCore } from "@vipierozan99/solid-native-core/testing";
import { _setAnimated, _unexpectedDiagnostics, cleanup, matchers } from "./index";

new FakeGestureHandler().install();

// Named stores and top-level state register as the app's modules load (docs/testing.md, "App state").
installStateAccess();

// toBeDisabled, toHaveTextContent and the rest (RN Testing Library's matchers).
expect.extend(matchers);

// waitFor and longPress advance Vitest's fake timers when a test uses them.
(globalThis as { __solidNativeVi?: unknown }).__solidNativeVi = vi;

// @vipierozan99/solid-native-animated, if the app has it: render runs its UI graph in the test.
try {
  _setAnimated(await import("@vipierozan99/solid-native-animated/testing"));
} catch {
  _setAnimated(null);
}

// Dev warnings raised during each test (docs/diagnostics.md): with `diagnostics: "fail"`, one the
// test didn't allow fails it.
declare const __SOLID_NATIVE_DIAGNOSTICS__: "fail" | "off" | undefined;
const failOnDiagnostics = typeof __SOLID_NATIVE_DIAGNOSTICS__ !== "undefined" && __SOLID_NATIVE_DIAGNOSTICS__ === "fail";
let capture: DiagnosticCapture | undefined;
beforeEach(() => {
  capture = OBSERVE?.diagnostics.capture();
});

afterEach(() => {
  const events = capture?.stop() ?? [];
  capture = undefined;
  cleanup();
  resetCore();
  resetNativeStubs();
  // An error that escapes every boundary halts Solid's reactivity for good: a test expecting
  // `render` to throw would halt the tests after it.
  resetErrorHalt();
  // Each test sees the warnings it causes, even ones an earlier test caused.
  resetDevWarnings();
  const unexpected = _unexpectedDiagnostics(events);
  if (failOnDiagnostics && unexpected.length > 0) {
    throw new Error(
      `The test raised ${unexpected.length === 1 ? "a dev warning" : `${unexpected.length} dev warnings`} it didn't allow (allowDiagnostics(code) allows one):\n` +
        unexpected.map((e) => `- ${e.message}${e.ownerPath ? `\n  in ${e.ownerPath.join(" › ")}` : ""}${e.loc ? `\n  at ${e.loc}` : ""}`).join("\n"),
    );
  }
});
