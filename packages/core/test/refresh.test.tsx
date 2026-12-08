import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { Text, View } from "@vipierozan99/solid-native-core";
import { hot, refreshRuntime } from "../../renderer/src/refresh";

const ROOT = 51;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  hot.enabled = true;
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  hot.enabled = false;
});


describe("fast refresh", () => {
  it("swaps an edited component in place, keeping its parent's state", async () => {
    // What Metro does: register each module's exports after the module runs.
    function Greeting(props: { name: string }) {
      return <Text testID="greeting">Hello {props.name}</Text>;
    }
    refreshRuntime.register(Greeting, "test %exports% Greeting");

    const [name, setName] = createSignal("Ada");
    let parentRuns = 0;
    function Screen() {
      parentRuns++;
      return (
        <View>
          <Greeting name={name()} />
          <Text testID="other">unchanged</Text>
        </View>
      );
    }
    dispose = render(() => <Screen />, ROOT);
    await nextCommit();
    const other = fabric.findByTestID(ROOT, "other").tag;
    setName("Grace");
    await nextCommit();
    expect(JSON.stringify(fabric.toJSON(ROOT))).toContain("Grace");

    // The module is edited and runs again: a new function under the same id.
    function GreetingV2(props: { name: string }) {
      return <Text testID="greeting">Hi, {props.name}!</Text>;
    }
    refreshRuntime.register(GreetingV2, "test %exports% Greeting");
    expect(refreshRuntime.getFamilyByType(GreetingV2)).toBe(refreshRuntime.getFamilyByType(Greeting));
    refreshRuntime.performReactRefresh();
    await nextCommit();

    const json = JSON.stringify(fabric.toJSON(ROOT));
    expect(json).toContain("Hi, ");
    expect(json).toContain("Grace");
    expect(json).not.toContain("Hello");
    // Only the edited component re-rendered: the parent didn't run again, and its other
    // children kept their views.
    expect(parentRuns).toBe(1);
    expect(fabric.findByTestID(ROOT, "other").tag).toBe(other);
  });

  it("knows components by their name, as Metro asks", () => {
    expect(refreshRuntime.isLikelyComponentType(function Row() {})).toBe(true);
    expect(refreshRuntime.isLikelyComponentType(function useThing() {})).toBe(false);
    expect(refreshRuntime.isLikelyComponentType({ styles: 1 })).toBe(false);
  });
});
