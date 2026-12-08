import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric } from "@vipierozan99/solid-native-renderer/testing";
import { requireNativeView, type ExpoViewHandle } from "@vipierozan99/solid-native-expo/views";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 41;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

class SharedObject {
  constructor(readonly __expo_shared_object_id__: number) {}
}

beforeEach(() => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  (globalThis as { expo?: unknown }).expo = {
    __expo_app_identifier__: "spike",
    SharedObject,
    getViewConfig: (moduleName: string) =>
      moduleName === "ExpoImage" ? { validAttributes: {}, directEventTypes: { topLoad: { registrationName: "onLoad" }, topDisplay: { registrationName: "onDisplayDone" } } } : null,
  };
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete (globalThis as { expo?: unknown }).expo;
  vi.useRealTimers();
});

describe("requireNativeView", () => {
  it("creates Expo's adapter component, sends shared objects by id and calls events by their registration names", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const Image = requireNativeView<{ source?: unknown; contentFit?: string; onLoad?: () => void; onDisplayDone?: () => void }>("ExpoImage");
    const onLoad = vi.fn();
    const onDisplayDone = vi.fn();
    const [fit, setFit] = createSignal("cover");
    let handle: ExpoViewHandle | undefined;
    dispose = render(
      () => <Image testID="image" source={new SharedObject(7)} contentFit={fit()} onLoad={onLoad} onDisplayDone={onDisplayDone} ref={(h) => (handle = h)} />,
      ROOT,
    );
    await vi.advanceTimersByTimeAsync(0);
    const node = fabric.findByTestID(ROOT, "image");
    expect(node.viewName).toBe("ViewManagerAdapter_ExpoImage_spike");
    expect(node.props).toMatchObject({ source: 7, contentFit: "cover", onLoad: true });
    expect(handle?.nativeTag).toBe(node.tag);

    setFit("contain");
    await vi.advanceTimersByTimeAsync(0);
    expect(fabric.findByTestID(ROOT, "image").props.contentFit).toBe("contain");

    fabric.dispatchEvent(node, "topLoad");
    fabric.dispatchEvent(node, "topDisplay");
    expect(onLoad).toHaveBeenCalledOnce();
    expect(onDisplayDone).toHaveBeenCalledOnce();
  });

  it("names a module's named view, and warns when the module has no such view", async () => {
    allowDiagnostics("SN_NO_NATIVE_VIEW");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Gradient = requireNativeView("ExpoLinearGradient", "Gradient");
    expect(warn).toHaveBeenCalledOnce();
    dispose = render(() => <Gradient testID="g" />, ROOT);
    await vi.advanceTimersByTimeAsync(0);
    expect(fabric.findByTestID(ROOT, "g").viewName).toBe("ViewManagerAdapter_ExpoLinearGradient_Gradient_spike");
  });
});
