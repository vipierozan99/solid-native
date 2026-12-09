import { describe, expect, it } from "vitest";
import { Alert, DeviceEventEmitter, Linking, NativeEventEmitter, NativeModules, Platform, TurboModuleRegistry } from "react-native";
import { native } from "@vipierozan99/solid-native-testing";

// App code and libraries import RN's imperative APIs from "react-native", which the app's Metro
// config resolves to a React-free index; in tests, to the same fakes as core's APIs.
describe('importing from "react-native" in a test', () => {
  it("gets the fakes `native` drives", async () => {
    expect(Platform.OS).toBe("android");
    await Linking.openURL("https://example.com");
    Alert.alert("Saved");
    expect(native.openedURLs).toEqual(["https://example.com"]);
    expect(native.alerts.map((a) => a.title)).toEqual(["Saved"]);
  });

  it("has no native modules, and a native module's events come from DeviceEventEmitter", () => {
    expect(NativeModules.Anything).toBeUndefined();
    expect(TurboModuleRegistry.get("Anything")).toBeNull();
    expect(() => TurboModuleRegistry.getEnforcing("Anything")).toThrow(/vi\.mock/);
    const got: unknown[] = [];
    const subscription = new NativeEventEmitter().addListener("progress", (value) => got.push(value));
    DeviceEventEmitter.emit("progress", 0.5);
    subscription.remove();
    DeviceEventEmitter.emit("progress", 1);
    expect(got).toEqual([0.5]);
  });
});
