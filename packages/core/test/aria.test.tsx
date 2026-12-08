import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSignal, flush } from "solid-js";
import { render, type HostNode } from "@vipierozan99/solid-native-renderer";
import { accessibilityAnnouncements, accessibilityState, DeviceEventEmitter, FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { AccessibilityInfo, Clipboard, screenReaderEnabled, Text, View } from "@vipierozan99/solid-native-core";

const ROOT = 41;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

describe("aria props", () => {
  it("map to native's accessibility props, as RN's", async () => {
    await mount(() => (
      <View
        testID="v"
        id="main"
        tabIndex={0}
        role="button"
        aria-label="Save"
        aria-labelledby="a, b"
        aria-live="off"
        aria-hidden
        aria-busy
        aria-checked="mixed"
        aria-valuenow={3}
        aria-valuetext="three"
      />
    ));
    const props = fabric.findByTestID(ROOT, "v").props;
    expect(props).toMatchObject({
      nativeID: "main",
      focusable: true,
      role: "button",
      accessibilityLabel: "Save",
      accessibilityLabelledBy: ["a", "b"],
      accessibilityLiveRegion: "none",
      accessibilityElementsHidden: true,
      importantForAccessibility: "no-hide-descendants",
      accessibilityState: { busy: true, checked: "mixed" },
      accessibilityValue: { now: 3, text: "three" },
    });
    expect(props).not.toHaveProperty("aria-label");
    expect(props).not.toHaveProperty("id");
  });

  it("win over the native props, which come back when they go", async () => {
    const [label, setLabel] = createSignal<string | undefined>("Aria");
    const [selected, setSelected] = createSignal<boolean | undefined>(true);
    const [hidden, setHidden] = createSignal<boolean | undefined>(true);
    await mount(() => (
      <Text
        testID="t"
        accessibilityLabel="Own"
        aria-label={label()}
        accessibilityState={{ disabled: true, selected: false }}
        aria-selected={selected()}
        importantForAccessibility="yes"
        aria-hidden={hidden()}
      >
        hi
      </Text>
    ));
    const props = () => fabric.findByTestID(ROOT, "t").props;
    expect(props()).toMatchObject({
      accessibilityLabel: "Aria",
      accessibilityState: { disabled: true, selected: true },
      importantForAccessibility: "no-hide-descendants",
    });
    setLabel(undefined);
    setSelected(undefined);
    setHidden(undefined);
    await nextCommit();
    expect(props()).toMatchObject({
      accessibilityLabel: "Own",
      accessibilityState: { disabled: true, selected: false },
      importantForAccessibility: "yes",
    });
  });

  it("keep the native prop's later values under the aria one", async () => {
    const [own, setOwn] = createSignal<Record<string, boolean>>({ disabled: false });
    await mount(() => <View testID="v" accessibilityState={own()} aria-expanded />);
    setOwn({ disabled: true });
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "v").props.accessibilityState).toEqual({ disabled: true, expanded: true });
  });
});

describe("AccessibilityInfo", () => {
  it("queries Android's module, announces, and sends events from a node", async () => {
    accessibilityState.reduceMotion = true;
    expect(await AccessibilityInfo.isReduceMotionEnabled()).toBe(true);
    expect(await AccessibilityInfo.isScreenReaderEnabled()).toBe(false);
    expect(await AccessibilityInfo.isBoldTextEnabled()).toBe(false);
    expect(await AccessibilityInfo.getRecommendedTimeoutMillis(3000)).toBe(3000);
    AccessibilityInfo.announceForAccessibility("Saved");
    expect(accessibilityAnnouncements).toContain("Saved");

    let node!: HostNode;
    await mount(() => <View ref={(n: HostNode) => (node = n)} testID="v" />);
    AccessibilityInfo.sendAccessibilityEvent(node, "focus");
    expect(fabric.accessibilityEvents).toEqual([[fabric.findByTestID(ROOT, "v").tag, "focus"]]);
    accessibilityState.reduceMotion = false;
  });

  it("has settings as signals, kept current by native's events", async () => {
    accessibilityState.touchExploration = true;
    let enabled!: () => boolean;
    await mount(() => {
      enabled = screenReaderEnabled();
      return <View />;
    });
    expect(enabled()).toBe(true);
    DeviceEventEmitter.emit("touchExplorationDidChange", false);
    flush();
    expect(enabled()).toBe(false);
    accessibilityState.touchExploration = false;
  });
});

describe("Clipboard", () => {
  it("sets and gets a string", async () => {
    Clipboard.setString("copied");
    expect(await Clipboard.getString()).toBe("copied");
  });
});
