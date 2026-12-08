import { createSignal, For, onCleanup, Show, untrack } from "solid-js";
import type { HostNode, NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import type { DevtoolsApi } from "@vipierozan99/solid-native-renderer/devtools";
import RCTDeviceEventEmitter from "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter";
import { Text, View } from "./index";
import { Pressable } from "./pressable";

const devtools = () => (globalThis as { __SOLID_NATIVE_DEVTOOLS__?: DevtoolsApi }).__SOLID_NATIVE_DEVTOOLS__;

/** A touch event: where it is on the page. */
const pageOf = (event: NativeSyntheticEvent) => event.nativeEvent as { pageX: number; pageY: number };
type Info = ReturnType<DevtoolsApi["info"]>;

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;
const MONO = { fontFamily: "monospace", fontSize: 11, color: "#cbd5e0" } as const;
/** Style lines the panel shows before "+ n more". */
const STYLE_LINES = 8;

/**
 * The dev menu's "Toggle Element Inspector" (docs/devtools.md), which RN implements in React:
 * native emits `toggleElementInspector` and React's AppContainer draws its inspector. Here,
 * while it's on, a layer over the app takes the touches: the view under the finger is outlined
 * (margin, border, padding, content), and a panel shows the app components it was made in, its
 * size and box, and its style. Lifting the finger selects it in DevTools' Elements tab when
 * DevTools is open, and makes it `$0` in the Console. Drawn with `DevOverlay`, in dev only.
 */
export function ElementInspector() {
  const [active, setActive] = createSignal(false);
  const subscription = RCTDeviceEventEmitter.addListener("toggleElementInspector", () => setActive(!active()));
  onCleanup(() => subscription.remove());

  return (
    <Show when={active() && devtools()}>
      {(api) => <Inspector api={api()} close={() => setActive(false)} />}
    </Show>
  );
}

function Inspector(props: { api: DevtoolsApi; close: () => void }) {
  // Kept, read once: `Show`'s accessor is stale by the time the cleanup below runs.
  const api = untrack(() => props.api);
  const [info, setInfo] = createSignal<Info | null>(null);
  const [height, setHeight] = createSignal(0);
  let current: HostNode | null = null;

  const track = (event: NativeSyntheticEvent) => {
    const { pageX, pageY } = pageOf(event);
    const node = api.hit(pageX, pageY);
    if (node === current) return;
    current = node;
    api.outline(node);
    setInfo(node ? api.info(node) : null);
  };
  onCleanup(() => api.outline(null));

  // Out of the way of the view it describes: at the top when the view is in the bottom half.
  const atTop = () => {
    const box = info()?.box;
    return !!box && box.rect[1] + box.rect[3] / 2 > height() / 2;
  };

  return (
    <View ref={(node: HostNode) => api.hide(node)} style={FILL} testID="elementInspector">
      <View
        style={FILL}
        collapsable={false}
        onLayout={(event: NativeSyntheticEvent) => void setHeight((event.nativeEvent as { layout: { height: number } }).layout.height)}
        onTouchStart={track}
        onTouchMove={track}
        onTouchEnd={() => current && api.select(current)}
      />
      <View
        style={{
          position: "absolute",
          left: 8,
          right: 8,
          ...(atTop() ? { top: 40 } : { bottom: 24 }),
          backgroundColor: "rgba(26, 32, 44, 0.94)",
          borderRadius: 10,
          padding: 12,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
          <Text style={{ color: "white", fontWeight: "700", fontSize: 13, flex: 1 }}>Element Inspector</Text>
          <Pressable testID="elementInspectorClose" onPress={() => props.close()} hitSlop={12}>
            <Text style={{ color: "#a0aec0", fontSize: 16, paddingHorizontal: 4 }}>✕</Text>
          </Pressable>
        </View>
        <Show when={info()} fallback={<Text style={{ color: "#a0aec0", fontSize: 12 }}>Touch a view to inspect it.</Text>}>
          {(shown) => <Details info={shown()} />}
        </Show>
      </View>
    </View>
  );
}

function Details(props: { info: Info }) {
  const box = () => props.info.box;
  const edges = (name: string, e: readonly number[]) =>
    e.some((v) => v !== 0) ? `${name} ${e[0] === e[1] && e[1] === e[2] && e[2] === e[3] ? e[0] : e.join(" ")}` : "";
  const style = () => props.info.style;
  return (
    <>
      <Text testID="elementInspectorName" style={{ color: "#90cdf4", fontWeight: "600", fontSize: 13 }}>
        {props.info.name}
        {props.info.testID ? <Text style={{ color: "#a0aec0", fontWeight: "400" }}>{`  #${props.info.testID}`}</Text> : null}
      </Text>
      <Show when={props.info.components.length > 0}>
        <Text testID="elementInspectorPath" numberOfLines={2} style={{ color: "#e2e8f0", fontSize: 12, marginTop: 2 }}>
          {props.info.components.join(" › ")}
        </Text>
      </Show>
      <Show when={box()}>
        {(b) => (
          <Text style={[MONO, { marginTop: 6 }]}>
            {[`${round(b().rect[2])} × ${round(b().rect[3])} at ${round(b().rect[0])}, ${round(b().rect[1])}`, edges("margin", b().margin), edges("border", b().border), edges("padding", b().padding)]
              .filter(Boolean)
              .join("   ")}
          </Text>
        )}
      </Show>
      <Show when={style().length > 0}>
        <View style={{ marginTop: 6 }}>
          <For each={style().slice(0, STYLE_LINES)}>
            {([key, value]) => (
              <Text numberOfLines={1} style={MONO}>
                <Text style={{ color: "#f6ad55" }}>{key}</Text>: {value}
              </Text>
            )}
          </For>
          <Show when={style().length > STYLE_LINES}>
            <Text style={[MONO, { color: "#718096" }]}>+ {style().length - STYLE_LINES} more (DevTools' Elements tab has them all)</Text>
          </Show>
        </View>
      </Show>
    </>
  );
}

const round = (n: number) => Math.round(n * 10) / 10;
