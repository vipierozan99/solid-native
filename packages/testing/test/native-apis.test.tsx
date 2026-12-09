import { createSignal, onCleanup, Show } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import {
  Alert,
  Appearance,
  AppState,
  BackHandler,
  colorScheme,
  I18nManager,
  Image,
  Linking,
  Modal,
  PermissionsAndroid,
  PixelRatio,
  Platform,
  Pressable,
  SafeAreaProvider,
  StatusBar,
  safeAreaInsets,
  Share,
  Text,
  ToastAndroid,
  useColorScheme,
  useSafeAreaFrame,
  useSafeAreaInsets,
  useWindowDimensions,
  Vibration,
  View,
  windowDimensions,
} from "@vipierozan99/solid-native-core";
import { act, fireEvent, native, render, screen, waitFor } from "@vipierozan99/solid-native-testing";

function DeleteButton(props: { onDelete: () => void }) {
  return (
    <Pressable
      testID="delete"
      onPress={() =>
        Alert.alert("Delete?", "This can't be undone.", [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: props.onDelete },
        ])
      }
    >
      <Text>Delete</Text>
    </Pressable>
  );
}

describe("native: RN's imperative APIs in tests", () => {
  it("records an alert and presses its buttons", () => {
    const onDelete = vi.fn();
    render(() => <DeleteButton onDelete={onDelete} />);
    fireEvent.press(screen.getByTestId("delete"));
    expect(native.alerts).toMatchObject([{ title: "Delete?", message: "This can't be undone." }]);

    native.pressAlertButton("Cancel");
    expect(onDelete).not.toHaveBeenCalled();
    expect(native.alerts).toHaveLength(0);

    fireEvent.press(screen.getByTestId("delete"));
    native.pressAlertButton("Delete");
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("commits what an alert button's handler changed", () => {
    function Confirm() {
      const [done, setDone] = createSignal(false);
      return (
        <Pressable testID="go" onPress={() => Alert.alert("Sure?", undefined, [{ text: "Yes", onPress: () => setDone(true) }])}>
          <Text testID="state">{done() ? "done" : "idle"}</Text>
        </Pressable>
      );
    }
    render(() => <Confirm />);
    fireEvent.press(screen.getByTestId("go"));
    native.pressAlertButton("Yes");
    expect(screen.getByTestId("state").text).toBe("done");
  });

  it("says which buttons an alert has when the one asked for isn't there", () => {
    Alert.alert("Saved");
    expect(() => native.pressAlertButton("Cancel")).toThrow(`the alert "Saved" has "OK"`);
    expect(() => {
      native.pressAlertButton("OK");
      native.pressAlertButton("OK");
    }).toThrow("no alert is showing");
  });

  it("starts each test with no alerts left over", () => {
    expect(native.alerts).toHaveLength(0);
  });

  it("records opened URLs and lets a test refuse them", async () => {
    await Linking.openURL("https://example.com");
    expect(native.openedURLs).toEqual(["https://example.com"]);
    native.linking.canOpen = (url) => !url.startsWith("tel:");
    expect(await Linking.canOpenURL("tel:123")).toBe(false);
    await expect(Linking.openURL("tel:123")).rejects.toThrow("Could not open URL");
  });

  it("sends a link from outside and the initial URL", async () => {
    native.linking.initialURL = "myapp://start";
    expect(await Linking.getInitialURL()).toBe("myapp://start");
    function Deep() {
      const [url, setUrl] = createSignal("none");
      const sub = Linking.addEventListener("url", (e) => setUrl(e.url));
      onCleanup(() => sub.remove());
      return <Text testID="url">{url()}</Text>;
    }
    render(() => <Deep />);
    native.openURL("myapp://item/7");
    expect(screen.getByTestId("url").text).toBe("myapp://item/7");
  });

  it("changes the app state, and the next test starts active", () => {
    function Status() {
      const [state, setState] = createSignal<string>(String(AppState.currentState));
      const sub = AppState.addEventListener("change", (s) => setState(String(s)));
      onCleanup(() => sub.remove());
      return <Text testID="state">{state()}</Text>;
    }
    render(() => <Status />);
    native.setAppState("background");
    expect(screen.getByTestId("state").text).toBe("background");
  });

  it("is active again", () => {
    expect(AppState.currentState).toBe("active");
  });

  it("plays system Back on BackHandler's listeners", () => {
    function Sheet() {
      const [open, setOpen] = createSignal(true);
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!open()) return false;
        setOpen(false);
        return true;
      });
      onCleanup(() => sub.remove());
      return <Show when={open()}><View testID="sheet" /></Show>;
    }
    render(() => <Sheet />);
    expect(native.pressBack()).toBe(true);
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(native.pressBack()).toBe(false);
  });

  it("changes dimensions and color scheme, and puts them back after the test", () => {
    render(() => (
      <Text testID="env">{`${windowDimensions().width} ${colorScheme()}`}</Text>
    ));
    // Merged into the current metrics: the scale, font scale and screen stay.
    native.setDimensions({ window: { width: 800, height: 400 } });
    native.setColorScheme("dark");
    expect(screen.getByTestId("env").text).toBe("800 dark");
  });

  it("starts with the default dimensions and light mode", () => {
    render(() => <Text testID="env">{`${windowDimensions().width} ${colorScheme()}`}</Text>);
    expect(screen.getByTestId("env").text).toBe("400 light");
  });

  it("grants permissions unless the test denies one", async () => {
    const camera = PermissionsAndroid.PERMISSIONS.CAMERA;
    expect(await PermissionsAndroid.request(camera)).toBe("granted");
    native.permissions[camera] = "denied";
    expect(await PermissionsAndroid.request(camera)).toBe("denied");
    expect(native.requestedPermissions).toEqual([camera, camera]);
  });

  it("records toasts, and Platform is Android", async () => {
    ToastAndroid.show("Saved", ToastAndroid.SHORT);
    expect(native.toasts).toEqual(["Saved"]);
    expect(Platform.OS).toBe("android");
    expect(Platform.select({ ios: 1, android: 2 })).toBe(2);
  });

  it("lets vi.spyOn replace an API's method", async () => {
    const open = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await Linking.openURL("https://spied");
    expect(open).toHaveBeenCalledWith("https://spied");
    expect(native.openedURLs).toEqual([]);
    open.mockRestore();
    await Linking.openURL("https://real");
    expect(native.openedURLs).toEqual(["https://real"]);
  });
});

describe("native: Back and toggles", () => {
  it("sends Back to the open Modal first, as its window takes it on Android", async () => {
    const { Modal } = await import("@vipierozan99/solid-native-core");
    function Dialog() {
      const [open, setOpen] = createSignal(true);
      return (
        <Modal visible={open()} onRequestClose={() => setOpen(false)}>
          <Text>In the dialog</Text>
        </Modal>
      );
    }
    render(() => <Dialog />);
    expect(native.pressBack()).toBe(true);
    expect(screen.queryByText("In the dialog")).toBeNull();
    expect(native.pressBack()).toBe(false);
  });
});

describe("fireEvent.press on a Switch", () => {
  it("toggles it, as a tap does, and does nothing when it's disabled", async () => {
    const { Switch } = await import("@vipierozan99/solid-native-core");
    const changes: boolean[] = [];
    const [disabled, setDisabled] = createSignal(false);
    function Setting() {
      const [on, setOn] = createSignal(false);
      return <Switch testID="sw" disabled={disabled()} value={on()} onValueChange={(v) => { changes.push(v); setOn(v); }} />;
    }
    render(() => <Setting />);
    fireEvent.press(screen.getByTestId("sw"));
    fireEvent.press(screen.getByTestId("sw"));
    expect(changes).toEqual([true, false]);
    expect(screen.getByRole("switch").props.on).toBe(false);
    act(() => setDisabled(true));
    fireEvent.press(screen.getByTestId("sw"));
    expect(changes).toEqual([true, false]);
  });
});

describe("without a screen", () => {
  it("waitFor and act work for logic tested without render", async () => {
    const { createRoot } = await import("solid-js");
    const store = createRoot(() => {
      const [items, setItems] = createSignal<string[]>([]);
      return { items, load: () => Promise.resolve().then(() => setItems(["a", "b"])), clear: () => setItems([]) };
    });
    void store.load();
    expect(await waitFor(() => {
      if (store.items().length !== 2) throw new Error("not loaded");
      return store.items();
    })).toEqual(["a", "b"]);
    act(() => store.clear());
    expect(store.items()).toEqual([]);
  });
});

describe("Image's functions", () => {
  it("sizes an image the test gave a size, and fails one it didn't", async () => {
    native.setImageSize("https://x/cat.png", 640, 480);
    await expect(Image.getSize("https://x/cat.png")).resolves.toEqual({ width: 640, height: 480 });
    await expect(Image.getSize("https://x/dog.png")).rejects.toThrow(/native\.setImageSize/);
  });

  it("records prefetches, which are then cached", async () => {
    await expect(Image.prefetch("https://x/a.png")).resolves.toBe(true);
    expect(native.prefetchedImages).toEqual(["https://x/a.png"]);
    await expect(Image.queryCache(["https://x/a.png", "https://x/b.png"])).resolves.toEqual({ "https://x/a.png": "disk/memory" });
  });

  it("starts each test with no sizes and nothing prefetched", async () => {
    expect(native.prefetchedImages).toEqual([]);
    await expect(Image.getSize("https://x/cat.png")).rejects.toThrow();
  });
});

describe("Modal", () => {
  it("calls onShow once it's shown, as native does when its window comes up", () => {
    const onShow = vi.fn();
    const [visible, setVisible] = createSignal(false);
    render(() => (
      <Modal visible={visible()} onShow={onShow}>
        <Text>Sheet</Text>
      </Modal>
    ));
    expect(onShow).not.toHaveBeenCalled();
    act(() => setVisible(true));
    expect(onShow).toHaveBeenCalledTimes(1);
    act(() => setVisible(false));
    act(() => setVisible(true));
    expect(onShow).toHaveBeenCalledTimes(2);
  });
});

describe("safe areas", () => {
  function Header() {
    const insets = safeAreaInsets();
    return <Text>{`top ${insets().top}`}</Text>;
  }

  it("are zero until the test sets them; providers get the change, and start with it", () => {
    const [more, setMore] = createSignal(false);
    render(() => (
      <View>
        <SafeAreaProvider>
          <Header />
        </SafeAreaProvider>
        <Show when={more()}>
          <SafeAreaProvider testID="later">
            <Header />
          </SafeAreaProvider>
        </Show>
      </View>
    ));
    expect(screen.getByText("top 0")).toBeOnTheScreen();
    native.setSafeAreaInsets({ top: 24 });
    expect(screen.getByText("top 24")).toBeOnTheScreen();
    act(() => setMore(true));
    expect(screen.getAllByText("top 24")).toHaveLength(2);
  });

  it("set before render reach the providers it mounts, and the library's hooks read them", () => {
    native.setSafeAreaInsets({ top: 24, bottom: 16 });
    function Insets() {
      return <Text>{`${useSafeAreaInsets().top},${useSafeAreaInsets().bottom} ${useSafeAreaFrame().width}x${useSafeAreaFrame().height}`}</Text>;
    }
    render(() => <Insets />, { wrapper: SafeAreaProvider });
    expect(screen.getByText("24,16 400x800")).toBeOnTheScreen();
  });

  it("start at zero in each test", () => {
    render(() => <Header />, { wrapper: SafeAreaProvider });
    expect(screen.getByText("top 0")).toBeOnTheScreen();
  });

});

describe("StatusBar", () => {
  it("shows the bar as the app set it: the last mounted StatusBar wins, then what's under it", async () => {
    const [dark, setDark] = createSignal(false);
    render(() => (
      <View>
        <StatusBar barStyle="dark-content" />
        <Show when={dark()}>
          <StatusBar barStyle="light-content" hidden />
        </Show>
      </View>
    ));
    await waitFor(() => expect(native.statusBar).toEqual({ barStyle: "dark-content", hidden: false }));
    act(() => setDark(true));
    await waitFor(() => expect(native.statusBar).toEqual({ barStyle: "light-content", hidden: true }));
    act(() => setDark(false));
    await waitFor(() => expect(native.statusBar).toEqual({ barStyle: "dark-content", hidden: false }));
    StatusBar.setHidden(true);
  });

  it("starts each test as a fresh app: what the last test set is gone", async () => {
    expect(native.statusBar).toEqual({ barStyle: null, hidden: false });
    render(() => <StatusBar barStyle="light-content" />);
    await waitFor(() => expect(native.statusBar).toEqual({ barStyle: "light-content", hidden: false }));
  });
});

describe("React Native's device APIs", () => {
  it("PixelRatio and I18nManager answer as a 2x phone, left to right", () => {
    expect(PixelRatio.get()).toBe(2);
    expect(PixelRatio.getFontScale()).toBe(1);
    expect(PixelRatio.roundToNearestPixel(1.3)).toBe(1.5);
    expect(PixelRatio.getPixelSizeForLayoutSize(10)).toBe(20);
    expect(I18nManager.isRTL).toBe(false);
  });

  it("Appearance follows the system's scheme and tells its listeners", async () => {
    const seen: unknown[] = [];
    const subscription = Appearance.addChangeListener(({ colorScheme }) => seen.push(colorScheme));
    native.setColorScheme("dark");
    expect(Appearance.getColorScheme()).toBe("dark");
    await waitFor(() => expect(seen).toEqual(["dark"]));
    subscription.remove();
  });

  it("Share and Vibration record what the app asked", async () => {
    expect(await Share.share({ message: "hi" })).toEqual({ action: "sharedAction" });
    expect(native.shared).toEqual([{ content: { message: "hi" } }]);
    Vibration.vibrate(100);
    expect(native.vibrations).toEqual([100]);
  });

  it("useWindowDimensions and useColorScheme, read in JSX, follow a turn and a scheme change", async () => {
    function Screen() {
      return <Text testID="env">{`${useWindowDimensions().width}x${useWindowDimensions().height} ${useColorScheme()}`}</Text>;
    }
    render(() => <Screen />);
    expect(screen.getByTestId("env")).toHaveTextContent("400x800 light");
    native.setDimensions({ window: { width: 800, height: 400 } });
    native.setColorScheme("dark");
    await waitFor(() => expect(screen.getByTestId("env")).toHaveTextContent("800x400 dark"));
  });
});
