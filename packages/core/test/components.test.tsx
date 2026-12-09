import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installTestUILayer } from "@vipierozan99/solid-native-core/ui/testing";
import { createSignal, untrack } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { DeviceEventEmitter, FakeFabric, nextCommit, statusBarCalls } from "@vipierozan99/solid-native-renderer/testing";
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  RefreshControl,
  SafeAreaProvider,
  SafeAreaView,
  safeAreaInsets,
  ScrollView,
  StatusBar,
  Switch,
  Text,
  TextInput,
  View,
} from "@vipierozan99/solid-native-core";
import { setImageLoader } from "../src/image";

const ROOT = 41;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  installTestUILayer();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

const byView = (viewName: string) => fabric.findAll(ROOT, (node) => node.viewName === viewName);

describe("ActivityIndicator", () => {
  it("is a ProgressBar in a centering view, sized and colored", async () => {
    await mount(() => <ActivityIndicator testID="spinner" size="large" color="red" />);
    const container = fabric.findByTestID(ROOT, "spinner");
    expect(container.viewName).toBe("RCTView");
    const [bar] = container.children;
    expect(bar!.viewName).toBe("AndroidProgressBar");
    expect(bar!.props).toMatchObject({ styleAttr: "Normal", indeterminate: true, animating: true, color: -65536, width: 36, height: 36 });
  });
});

describe("Switch", () => {
  it("follows value, and flips native back when the app doesn't take a toggle", async () => {
    const [on, setOn] = createSignal(false);
    let accept = true;
    const seen: boolean[] = [];
    await mount(() => (
      <Switch
        testID="switch"
        value={on()}
        trackColor={{ true: "red" }}
        onValueChange={(value) => {
          seen.push(value);
          if (accept) setOn(value);
        }}
      />
    ));
    const tag = fabric.findByTestID(ROOT, "switch").tag;
    expect(fabric.findByTestID(ROOT, "switch").props).toMatchObject({ on: false, enabled: true, trackColorForTrue: -65536 });

    fabric.dispatchEvent(fabric.findByTestID(ROOT, "switch"), "topChange", { value: true });
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "switch").props.on).toBe(true);
    expect(fabric.commands).toEqual([]);

    accept = false;
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "switch"), "topChange", { value: false });
    expect(seen).toEqual([true, false]);
    expect(fabric.commands).toEqual([[tag, "setNativeValue", [true]]]);
  });
});

describe("Image", () => {
  it("sends sources, sizes from a single source, and reads resizeMode from style", async () => {
    await mount(() => (
      <>
        <Image testID="remote" source={{ uri: "https://x/a.png", width: 40, height: 30, headers: { A: "1" } }} style={{ resizeMode: "contain" }} />
        <Image testID="asset" source={7} alt="Logo" onLoad={() => {}} />
      </>
    ));
    expect(fabric.findByTestID(ROOT, "remote").props).toMatchObject({
      source: [{ uri: "https://x/a.png", width: 40, height: 30 }],
      headers: { A: "1" },
      resizeMode: "contain",
      width: 40,
      height: 30,
      overflow: "hidden",
      shouldNotifyLoadEvents: false,
    });
    expect(fabric.findByTestID(ROOT, "asset").props).toMatchObject({
      source: [{ uri: "asset:7" }],
      resizeMode: "cover",
      accessible: true,
      accessibilityLabel: "Logo",
      shouldNotifyLoadEvents: true,
    });
  });

  it("calls load handlers with the event", async () => {
    const loaded: unknown[] = [];
    await mount(() => <Image testID="img" src="https://x/b.png" onLoad={(event) => loaded.push(event.nativeEvent.source)} />);
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "img"), "topLoad", { source: { uri: "https://x/b.png", width: 1, height: 2 } });
    expect(loaded).toEqual([{ uri: "https://x/b.png", width: 1, height: 2 }]);
  });
});

describe("ImageBackground", () => {
  it("puts the image behind the children, filling the view, with the view's size and imageStyle", async () => {
    const [width, setWidth] = createSignal(200);
    let image: unknown;
    let view: unknown;
    await mount(() => (
      <ImageBackground
        testID="bg"
        ref={(node: unknown) => (view = node)}
        imageRef={(node) => (image = node)}
        source={{ uri: "https://x/bg.png" }}
        resizeMode="contain"
        style={{ width: width(), height: 100, padding: 8 }}
        imageStyle={{ borderRadius: 4 }}
      >
        <Text testID="over">Over</Text>
      </ImageBackground>
    ));
    const img = fabric.findByTestID(ROOT, "bg");
    expect(img.viewName).toBe("RCTImageView");
    expect(img.props).toMatchObject({ source: [{ uri: "https://x/bg.png" }], resizeMode: "contain", position: "absolute", left: 0, top: 0, right: 0, bottom: 0, width: 200, height: 100, borderRadius: 4 });
    expect(img.props.padding).toBeUndefined();
    const outer = byView("RCTView").find((v) => v.children.some((c) => c.tag === img.tag))!;
    expect(outer.viewName).toBe("RCTView");
    expect(outer.props).toMatchObject({ width: 200, height: 100, padding: 8 });
    // The image first, so the children draw over it.
    expect(outer.children.map((c) => c.viewName)).toEqual(["RCTImageView", "RCTText"]);
    expect(image).toBeDefined();
    expect(view).toBeDefined();
    expect(image).not.toBe(view);
    setWidth(300);
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "bg").props.width).toBe(300);
  });
});

describe("ImageBackground without refs", () => {
  it("renders", async () => {
    await mount(() => <ImageBackground testID="plain" source={7} style={{ height: 40 }} />);
    expect(fabric.findByTestID(ROOT, "plain").props).toMatchObject({ height: 40, position: "absolute" });
  });
});

describe("Image statics", () => {
  afterEach(() => setImageLoader(undefined));

  it("getSize, prefetch, abortPrefetch and queryCache go to RN's image loader, as RN's do", async () => {
    const calls: unknown[][] = [];
    setImageLoader({
      getSize: async (uri) => (calls.push(["getSize", uri]), { width: 640, height: 480 }),
      getSizeWithHeaders: async (uri, headers) => (calls.push(["getSizeWithHeaders", uri, headers]), { width: 1, height: 2 }),
      prefetchImage: async (uri, id) => (calls.push(["prefetchImage", uri, id]), true),
      abortRequest: (id) => void calls.push(["abortRequest", id]),
      queryCache: async (uris) => (calls.push(["queryCache", uris]), { [uris[0]!]: "disk" as const }),
    });
    expect(await Image.getSize("https://x/a.png")).toEqual({ width: 640, height: 480 });
    const sized = await new Promise((resolve) => Image.getSize("https://x/a.png", (w, h) => resolve([w, h])));
    expect(sized).toEqual([640, 480]);
    expect(await Image.getSizeWithHeaders("https://x/b.png", { A: "1" })).toEqual({ width: 1, height: 2 });
    let id = 0;
    expect(await Image.prefetch("https://x/c.png", (requestId) => (id = requestId))).toBe(true);
    Image.abortPrefetch(id);
    expect(await Image.queryCache(["https://x/c.png"])).toEqual({ "https://x/c.png": "disk" });
    expect(calls).toEqual([
      ["getSize", "https://x/a.png"],
      ["getSize", "https://x/a.png"],
      ["getSizeWithHeaders", "https://x/b.png", { A: "1" }],
      ["prefetchImage", "https://x/c.png", id],
      ["abortRequest", id],
      ["queryCache", ["https://x/c.png"]],
    ]);
  });

  it("getSize's callback form calls failure when it fails", async () => {
    setImageLoader({ getSize: () => Promise.reject(new Error("404")) } as never);
    const error = await new Promise((resolve) => Image.getSize("https://x/missing.png", () => {}, resolve));
    expect(String(error)).toContain("404");
  });
});

describe("Modal", () => {
  it("exists only while visible, and asks to close on Back", async () => {
    const [visible, setVisible] = createSignal(true);
    await mount(() => (
      <Modal visible={visible()} animationType="slide" onRequestClose={() => setVisible(false)}>
        <Text>Inside</Text>
      </Modal>
    ));
    const [host] = byView("RCTModalHostView");
    expect(host!.props).toMatchObject({ visible: true, animationType: "slide", presentationStyle: "fullScreen" });
    // Its own window, so its own gesture root view (Android) and gesture host, around the content.
    const root = host!.children[0]!;
    expect(root.viewName).toBe("RNGestureHandlerRootView");
    expect(root.children[0]!.viewName).toBe("RNGestureHandlerDetector");
    expect(root.children[0]!.children[0]!.props).toMatchObject({ backgroundColor: -1, flex: 1 });

    fabric.dispatchEvent(host!, "topRequestClose");
    await nextCommit();
    expect(byView("RCTModalHostView")).toEqual([]);
  });
});

describe("RefreshControl", () => {
  it("wraps the scroll view on Android and resets native when refreshing doesn't follow", async () => {
    const pulls: number[] = [];
    await mount(() => (
      <ScrollView testID="scroll" style={{ flex: 1, margin: 4 }} refreshControl={<RefreshControl refreshing={false} colors={["red"]} onRefresh={() => pulls.push(1)} />}>
        <Text>Row</Text>
      </ScrollView>
    ));
    const [layout] = byView("AndroidSwipeRefreshLayout");
    expect(layout!.props).toMatchObject({ refreshing: false, colors: [-65536], flex: 1, margin: 4 });
    expect(layout!.children[0]!.viewName).toBe("RCTScrollView");
    expect(layout!.children[0]!.props.margin).toBeUndefined();

    fabric.dispatchEvent(layout!, "topRefresh");
    expect(pulls).toEqual([1]);
    expect(fabric.commands).toEqual([[layout!.tag, "setNativeRefreshing", [false]]]);
  });

  it("takes a refreshing that follows the pull without a command", async () => {
    const [refreshing, setRefreshing] = createSignal(false);
    await mount(() => <ScrollView refreshControl={<RefreshControl refreshing={refreshing()} onRefresh={() => setRefreshing(true)} />} />);
    fabric.dispatchEvent(byView("AndroidSwipeRefreshLayout")[0]!, "topRefresh");
    await nextCommit();
    expect(byView("AndroidSwipeRefreshLayout")[0]!.props.refreshing).toBe(true);
    expect(fabric.commands).toEqual([]);
  });
});

describe("SafeAreaView", () => {
  it("is safe-area-context's view, with all four edges by default", async () => {
    await mount(() => <SafeAreaView testID="safe" style={{ flex: 1 }} />);
    expect(fabric.findByTestID(ROOT, "safe")).toMatchObject({
      viewName: "RNCSafeAreaView",
      props: { flex: 1, edges: { top: "additive", right: "additive", bottom: "additive", left: "additive" } },
    });
  });

  it("sends every edge, off when not listed, and follows the prop", async () => {
    const [edges, setEdges] = createSignal<("top" | "bottom")[]>(["top"]);
    await mount(() => <SafeAreaView testID="safe" edges={edges()} mode="margin" />);
    expect(fabric.findByTestID(ROOT, "safe")!.props).toMatchObject({ mode: "margin", edges: { top: "additive", right: "off", bottom: "off", left: "off" } });
    setEdges(["bottom"]);
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "safe")!.props.edges).toEqual({ top: "off", right: "off", bottom: "additive", left: "off" });
  });
});

describe("SafeAreaProvider", () => {
  it("gives its insets as a signal, updated by native's onInsetsChange", async () => {
    let reads = 0;
    function Header() {
      const insets = safeAreaInsets();
      return <View testID="header" style={{ paddingTop: (reads++, insets().top) }} />;
    }
    await mount(() => (
      <SafeAreaProvider initialMetrics={{ insets: { top: 24, right: 0, bottom: 0, left: 0 }, frame: { x: 0, y: 0, width: 400, height: 800 } }}>
        <Header />
      </SafeAreaProvider>
    ));
    const provider = byView("RNCSafeAreaProvider")[0]!;
    expect(provider.props).toMatchObject({ flex: 1 });
    expect(fabric.findByTestID(ROOT, "header")!.props.paddingTop).toBe(24);

    const metrics = (top: number) => ({ insets: { top, right: 0, bottom: 16, left: 0 }, frame: { x: 0, y: 0, width: 400, height: 800 } });
    fabric.dispatchEvent(provider, "topInsetsChange", metrics(32));
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "header")!.props.paddingTop).toBe(32);
    const before = reads;
    fabric.dispatchEvent(provider, "topInsetsChange", metrics(32));
    await nextCommit();
    expect(reads).toBe(before);
  });

  it("starts a nested provider from its parent's insets", async () => {
    let top = -1;
    function Read() {
      top = untrack(() => safeAreaInsets()().top);
      return <View />;
    }
    await mount(() => (
      <SafeAreaProvider initialMetrics={{ insets: { top: 24, right: 0, bottom: 0, left: 0 }, frame: { x: 0, y: 0, width: 1, height: 1 } }}>
        <SafeAreaProvider>
          <Read />
        </SafeAreaProvider>
      </SafeAreaProvider>
    ));
    expect(top).toBe(24);
  });

  it("gives the root provider's live insets to a read with no owner (after an await)", async () => {
    await mount(() => (
      <SafeAreaProvider initialMetrics={{ insets: { top: 24, right: 0, bottom: 0, left: 0 }, frame: { x: 0, y: 0, width: 1, height: 1 } }}>
        <SafeAreaProvider initialMetrics={{ insets: { top: 0, right: 0, bottom: 0, left: 0 }, frame: { x: 0, y: 0, width: 1, height: 1 } }}>
          <View />
        </SafeAreaProvider>
      </SafeAreaProvider>
    ));
    await Promise.resolve();
    const insets = safeAreaInsets();
    expect(insets().top).toBe(24);
    fabric.dispatchEvent(byView("RNCSafeAreaProvider")[0]!, "topInsetsChange", { insets: { top: 30, right: 0, bottom: 0, left: 0 }, frame: { x: 0, y: 0, width: 1, height: 1 } });
    await nextCommit();
    expect(insets().top).toBe(30);
  });
});

describe("StatusBar", () => {
  it("merges the mounted bars, last one winning, and goes back on unmount", async () => {
    statusBarCalls.length = 0;
    const [inner, setInner] = createSignal(true);
    const [style, setStyle] = createSignal<"light-content" | "dark-content">("light-content");
    await mount(() => (
      <View>
        <StatusBar barStyle="dark-content" hidden={false} />
        {inner() && <StatusBar barStyle={style()} />}
      </View>
    ));
    await Promise.resolve();
    expect(statusBarCalls).toEqual([
      ["setStyle", "light-content"],
      ["setHidden", false],
    ]);

    statusBarCalls.length = 0;
    setStyle("dark-content");
    await nextCommit();
    setStyle("light-content");
    await nextCommit();
    setInner(false);
    await nextCommit();
    expect(statusBarCalls).toEqual([
      ["setStyle", "dark-content"],
      ["setStyle", "light-content"],
      ["setStyle", "dark-content"],
    ]);
    expect(StatusBar.currentHeight).toBe(24);
  });
});

describe("StatusBar without one mounted", () => {
  it("goes back to the color scheme's style, not Android's light-icon default", async () => {
    statusBarCalls.length = 0;
    const [shown, setShown] = createSignal(true);
    await mount(() => <View>{shown() && <StatusBar barStyle="light-content" />}</View>);
    await Promise.resolve();
    setShown(false);
    await nextCommit();
    await Promise.resolve();
    expect(statusBarCalls.filter(([name]) => name === "setStyle")).toEqual([
      ["setStyle", "light-content"],
      ["setStyle", "dark-content"],
    ]);
  });
});

describe("KeyboardAvoidingView", () => {
  it("pads its bottom by the part the keyboard covers, in window coordinates", async () => {
    await mount(() => (
      <KeyboardAvoidingView testID="kav" behavior="padding" keyboardVerticalOffset={10} style={{ flex: 1 }}>
        <Text>Form</Text>
      </KeyboardAvoidingView>
    ));
    const kav = fabric.findByTestID(ROOT, "kav");
    fabric.setLayout(kav, { x: 0, y: 0, width: 400, height: 600, pageX: 0, pageY: 100 });
    expect(kav.props.paddingBottom).toBe(0);

    // The view ends at 700; the keyboard starts at 500, the offset moves that to 490.
    DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 } });
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "kav").props.paddingBottom).toBe(210);

    DeviceEventEmitter.emit("keyboardDidHide", null);
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "kav").props.paddingBottom).toBe(0);
  });

  it("moves its content with position", async () => {
    await mount(() => (
      <KeyboardAvoidingView testID="kav" behavior="position" contentContainerStyle={{ flex: 1 }}>
        <Text>Form</Text>
      </KeyboardAvoidingView>
    ));
    const kav = fabric.findByTestID(ROOT, "kav");
    fabric.setLayout(kav, { x: 0, y: 0, width: 400, height: 800, pageX: 0, pageY: 0 });
    DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 } });
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "kav").children[0]!.props).toMatchObject({ flex: 1, bottom: 300 });
    DeviceEventEmitter.emit("keyboardDidHide", null);
  });
});

describe("Keyboard", () => {
  it("tracks the keyboard and dismisses it by blurring the focused input", async () => {
    await mount(() => <TextInput testID="input" />);
    const input = fabric.findByTestID(ROOT, "input");
    fabric.dispatchEvent(input, "topFocus");
    DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 } });
    expect(Keyboard.isVisible()).toBe(true);
    expect(Keyboard.metrics()).toMatchObject({ screenY: 500 });
    Keyboard.dismiss();
    expect(fabric.commands).toEqual([[input.tag, "blur", []]]);
    DeviceEventEmitter.emit("keyboardDidHide", null);
    expect(Keyboard.isVisible()).toBe(false);
  });
});
