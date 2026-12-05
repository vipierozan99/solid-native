import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSignal } from "solid-js";
import { clearDevErrors, registerApp, setDevOverlay } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { DevOverlay, Text, View } from "@solid-native/core";
import { hot } from "../../renderer/src/refresh";
import { RETRY_DELAY } from "../../renderer/src/dev-errors";
import LogBox from "../../renderer/src/logbox-stub";

const ROOT = 61;
const native = globalThis as unknown as {
  RN$AppRegistry: { runApplication(appKey: string, params: object): void };
  RN$stopSurface(rootTag: number): void;
};
let fabric: FakeFabric;
let errorLog: typeof console.error;

beforeEach(() => {
  fabric = new FakeFabric().install();
  hot.enabled = true;
  setDevOverlay(DevOverlay);
  errorLog = console.error;
  console.error = () => {};
});

afterEach(() => {
  native.RN$stopSurface(ROOT);
  clearDevErrors();
  hot.enabled = false;
  console.error = errorLog;
});

const has = (testID: string) => fabric.findAll(ROOT, (n) => n.props.testID === testID).length > 0;
const text = () => JSON.stringify(fabric.toJSON(ROOT));

describe("dev overlay", () => {
  it("shows a render error over the app, and renders the app again when errors clear", async () => {
    const [broken, setBroken] = createSignal(false);
    function Screen() {
      return (
        <View testID="screen">
          {(() => {
            if (broken()) throw new Error("boom in render");
            return <Text>fine</Text>;
          })()}
        </View>
      );
    }
    registerApp("Overlay", Screen);
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await nextCommit();
    expect(has("screen")).toBe(true);
    expect(has("devOverlay")).toBe(false);

    setBroken(true);
    await nextCommit();
    expect(has("devOverlay")).toBe(true);
    expect(text()).toContain("Render error");
    expect(text()).toContain("boom in render");

    // The fix is saved: Metro applies it and the HMR client clears the logs.
    setBroken(false);
    LogBox.clearAllLogs();
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY + 10));
    await nextCommit();
    expect(has("devOverlay")).toBe(false);
    expect(has("screen")).toBe(true);
    expect(text()).toContain("fine");
  });

  it("shows exceptions RN reports, compile errors by their kind, and hides on Dismiss", async () => {
    registerApp("Overlay", () => <View testID="screen" />);
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await nextCommit();
    LogBox.addException({ message: "Error: TransformError SyntaxError: \u001b[31mUnexpected token\u001b[39m (42:55)", isFatal: true });
    await nextCommit();
    expect(text()).toContain("Compile error");
    expect(text()).toContain("TransformError SyntaxError: Unexpected token (42:55)");
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "devOverlayDismiss"), "topTouchStart");
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "devOverlayDismiss"), "topTouchEnd");
    await nextCommit();
    expect(has("devOverlay")).toBe(false);
    expect(has("screen")).toBe(true);
  });

  it("shows Expo's build errors as compile errors", async () => {
    registerApp("Overlay", () => <View testID="screen" />);
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await nextCommit();
    // Expo's HMR client: an HMRMetroBuildError, not RN's exception data.
    const error = Object.assign(new Error("Unexpected token (3:4)"), { name: "SyntaxError", originalMessage: "SyntaxError: Unexpected token (3:4)" });
    LogBox.addException(error as never);
    await nextCommit();
    expect(text()).toContain("Compile error");
    expect(text()).toContain("SyntaxError: Unexpected token (3:4)");
    // A new build started (Expo's HMR client): the compile error is stale.
    (LogBox as unknown as { clearCompileErrors(): void }).clearCompileErrors();
    await nextCommit();
    expect(has("devOverlay")).toBe(false);
  });
});
