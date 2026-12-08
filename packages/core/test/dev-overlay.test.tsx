import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemo, createSignal, Errored, Loading } from "solid-js";
import { clearDevErrors, devWarn, installDiagnosticsOverlay, registerApp, setDevOverlay, setDevWarningBadge } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { FakeGestureHandler } from "@solid-native/gestures/testing";
import { DevOverlay, RefreshControl, ScrollView, Text, View } from "@solid-native/core";
import { hot, refreshRuntime } from "../../renderer/src/refresh";
import { RETRY_DELAY, setSymbolicator } from "../../renderer/src/dev-errors";
import LogBox from "../../renderer/src/logbox-stub";
import { allowDiagnostics } from "@solid-native/testing";

const ROOT = 61;
const native = globalThis as unknown as {
  RN$AppRegistry: { runApplication(appKey: string, params: object): void };
  RN$stopSurface(rootTag: number): void;
};
let fabric: FakeFabric;
let gh: FakeGestureHandler;
let errorLog: typeof console.error;

beforeEach(() => {
  fabric = new FakeFabric().install();
  gh = new FakeGestureHandler(fabric).install();
  hot.enabled = true;
  setDevOverlay(DevOverlay);
  errorLog = console.error;
  console.error = () => {};
});

afterEach(() => {
  native.RN$stopSurface(ROOT);
  clearDevErrors();
  setSymbolicator(undefined);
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

  it("puts a hot RefreshControl around the scroll view", async () => {
    // Hot, a component's output is an accessor: ScrollView reads through it to the node.
    refreshRuntime.register(RefreshControl, "core %exports% RefreshControl");
    registerApp("Overlay", () => <ScrollView testID="scroll" refreshControl={<RefreshControl refreshing={false} />} />);
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await nextCommit();
    const [layout] = fabric.findAll(ROOT, (n) => n.viewName === "AndroidSwipeRefreshLayout");
    expect(layout!.children.map((n) => n.props.testID)).toEqual(["scroll"]);
  });

  it("leaves errors under the app's own Errored to it: its fallback shows, not the overlay", async () => {
    // In dev Metro registers every module's exports, Solid Native's `Text` included, so each
    // gets a dev boundary of its own between the read and the app's boundary.
    refreshRuntime.register(Text, "core %exports% Text");
    const [failing, setFailing] = createSignal(false);
    const load = (fail: boolean) => new Promise<string>((resolve, reject) => setTimeout(() => (fail ? reject(new Error("HTTP 503")) : resolve("quote")), 1));
    function Card() {
      // Created inside the boundary, in a hot component of its own.
      const data = createMemo(() => load(failing()));
      return <Text testID="data">{data()}</Text>;
    }
    refreshRuntime.register(Card, "app %exports% Card");
    registerApp("Overlay", () => (
      <View testID="screen">
        <Errored fallback={(error) => <Text testID="appFallback">{String(error())}</Text>}>
          <Loading fallback={<Text>loading</Text>}>
            <Card />
          </Loading>
        </Errored>
      </View>
    ));
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await nextCommit();
    expect(text()).toContain("quote");

    setFailing(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await nextCommit();
    expect(has("appFallback")).toBe(true);
    expect(text()).toContain("HTTP 503");
    expect(has("devOverlay")).toBe(false);
  });

  it("shows exceptions RN reports, compile errors by their kind, and hides on Dismiss", async () => {
    registerApp("Overlay", () => <View testID="screen" />);
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await nextCommit();
    LogBox.addException({ message: "Error: TransformError SyntaxError: \u001b[31mUnexpected token\u001b[39m (42:55)", isFatal: true });
    await nextCommit();
    expect(text()).toContain("Compile error");
    expect(text()).toContain("TransformError SyntaxError: Unexpected token (42:55)");
    gh.press(fabric.findByTestID(ROOT, "devOverlayDismiss"));
    await nextCommit();
    expect(has("devOverlay")).toBe(false);
    expect(has("screen")).toBe(true);
  });

  it("shows an error reported after Dismiss, though errors were cleared meanwhile", async () => {
    registerApp("Overlay", () => <View testID="screen" />);
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await nextCommit();
    LogBox.addException({ message: "Error: first", isFatal: false });
    LogBox.addException({ message: "Error: TransformError SyntaxError: broken (1:1)", isFatal: true });
    await nextCommit();
    gh.press(fabric.findByTestID(ROOT, "devOverlayDismiss"));
    await nextCommit();
    expect(has("devOverlay")).toBe(false);
    // Two showed when dismissed; the compile one goes, and a new one makes two again.
    (LogBox as unknown as { clearCompileErrors(): void }).clearCompileErrors();
    LogBox.addException({ message: "Error: second", isFatal: false });
    await nextCommit();
    expect(has("devOverlay")).toBe(true);
    expect(text()).toContain("second");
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

  it("shows the stack mapped to source, the app's frames first, with Metro's code frame", async () => {
    const posted: unknown[] = [];
    setSymbolicator({
      parse: () => [{ methodName: "App", file: "http://10.0.2.2:8081/index.bundle", lineNumber: 900, column: 12 }],
      async symbolicate(frames) {
        posted.push(frames);
        // As Metro: one frame per frame sent. The last is the store's probe, which maps under
        // node_modules.
        const source = [
          { methodName: "App", file: "/home/me/app/src/App.tsx", lineNumber: 13, column: 19 },
          { methodName: "createComponent", file: "/home/me/app/node_modules/@solid-native/renderer/src/renderer.ts", lineNumber: 40, column: 2, collapse: true },
          { methodName: "runWithOwner", file: "/home/me/app/node_modules/@solidjs/signals/dist/dev.js", lineNumber: 7, column: 1, collapse: true },
        ];
        return {
          stack: frames.map((_, i) =>
            i === frames.length - 1
              ? { methodName: "symbolicateError", file: "/home/me/app/node_modules/@solid-native/renderer/src/dev-errors.ts", lineNumber: 1, column: 0, collapse: true }
              : source[i]!,
          ),
          codeFrame: { fileName: "/home/me/app/src/App.tsx", content: "\u001b[31m> 13 |   throw new Error(\"boom\");\u001b[39m" },
        };
      },
    });
    registerApp("Overlay", () => <View testID="screen" />);
    native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
    await nextCommit();
    // RN's exception data carries an originalMessage too: still an uncaught error.
    const bundleFrame = (lineNumber: number) => ({ methodName: "?", file: "http://10.0.2.2:8081/index.bundle", lineNumber, column: 12 });
    LogBox.addException({ message: "Error: boom", originalMessage: "boom", stack: [bundleFrame(900), bundleFrame(901), bundleFrame(902)] });
    await nextCommit();
    await nextCommit();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toHaveLength(4); // the error's 3 frames and the probe
    expect(text()).toContain("Uncaught error");
    expect(text()).toContain("App (src/App.tsx:13:20)");
    expect(text()).not.toContain("createComponent");
    expect(text()).toContain("Show 2 framework frames"); // not the probe
    expect(text()).toContain("src/App.tsx");
    expect(text()).toContain('> 13 |   throw new Error(\\"boom\\");');
    expect(text()).not.toContain("\\u001b");

    gh.press(fabric.findByTestID(ROOT, "devOverlayFrames"));
    await nextCommit();
    expect(text()).toContain("createComponent (node_modules/@solid-native/renderer/src/renderer.ts:40:3)");
    expect(text()).toContain("Hide framework frames");
  });

  it("counts warnings in a badge, without covering the app, and opens them from it", async () => {
    allowDiagnostics("SN_INVALID_COLOR");
    const stop = installDiagnosticsOverlay();
    const warn = console.warn;
    console.warn = () => {};
    try {
      function Card() {
        devWarn("SN_INVALID_COLOR", "\"blu\" isn't a color.", { key: "blu" });
        return <View testID="screen" />;
      }
      registerApp("Overlay", () => <Card />);
      native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
      await nextCommit();
      await nextCommit();
      expect(has("devOverlay")).toBe(false);
      expect(text()).toContain("1 warning");

      gh.press(fabric.findByTestID(ROOT, "devOverlayWarnings"));
      await nextCommit();
      expect(has("devOverlay")).toBe(true);
      expect(text()).toContain("SN_INVALID_COLOR");
      expect(text()).toContain("isn't a color.");
      expect(text()).toContain("<Card>");
      expect(text()).toContain("guide/diagnostics/#sn_invalid_color");

      gh.press(fabric.findByTestID(ROOT, "devOverlayDismiss"));
      await nextCommit();
      expect(has("devOverlay")).toBe(false);
      expect(has("devOverlayWarnings")).toBe(false);
    } finally {
      console.warn = warn;
      stop();
    }
  });
  it("hides the badge when told to (e2e runs), and shows it again", async () => {
    allowDiagnostics("SN_INVALID_COLOR");
    const stop = installDiagnosticsOverlay();
    const warn = console.warn;
    console.warn = () => {};
    setDevWarningBadge(false);
    try {
      registerApp("Overlay", () => {
        devWarn("SN_INVALID_COLOR", "Not a color.", { key: "x" });
        return <View testID="screen" />;
      });
      native.RN$AppRegistry.runApplication("Overlay", { rootTag: ROOT });
      await nextCommit();
      await nextCommit();
      expect(has("devOverlayWarnings")).toBe(false);
      setDevWarningBadge(true);
      await nextCommit();
      await nextCommit();
      expect(has("devOverlayWarnings")).toBe(true);
    } finally {
      setDevWarningBadge(true);
      console.warn = warn;
      stop();
    }
  });
});
