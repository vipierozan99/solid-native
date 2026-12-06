import { createSignal, For, onCleanup, type JSX } from "solid-js";
import { createElement } from "@solid-native/renderer";
import { applyProps, Text, View } from "@solid-native/core";
import { createUIValue, withSpring } from "@solid-native/animated";

/**
 * The RNGH spike (docs/gestures.md): RNGH 3.5.1's native layer driven by hand, through its turbo
 * module and host components, without its React layer. A box dragged by a pan whose callbacks
 * are worklets (events consumed on the UI runtime), a tap counted in JS, and a pan + tap inside a
 * scroll view whose own Native gesture they arbitrate with. Launch with `--es screen rngh`.
 */
interface RNGH {
  getModuleId(): number;
  createGestureHandler(name: string, tag: number, config: object): void;
  setGestureHandlerConfig(tag: number, config: object): void;
  configureRelations(tag: number, relations: object): void;
  dropGestureHandler(tag: number): void;
  flushOperations(): void;
}

const rngh = () => (globalThis as unknown as { nativeModuleProxy: { RNGestureHandlerModule: RNGH } }).nativeModuleProxy.RNGestureHandlerModule;
let nextTag = 10_000;

function handler(name: string, config: object): number {
  const module = rngh();
  const tag = nextTag++;
  module.createGestureHandler(name, tag, {});
  module.setGestureHandlerConfig(tag, config);
  module.flushOperations();
  onCleanup(() => {
    module.dropGestureHandler(tag);
    module.flushOperations();
  });
  return tag;
}

type Payload = { handlerTag: number; state: number; oldState?: number; handlerData: Record<string, number> };

function Detector(props: {
  tags: number[];
  children: JSX.Element;
  onJS?: (event: { nativeEvent: Payload }) => void;
  onUI?: (payload: unknown) => void;
}): JSX.Element {
  const node = createElement("RNGestureHandlerDetector");
  applyProps(node, {
    handlerTags: props.tags,
    moduleId: rngh().getModuleId(),
    virtualChildren: [],
    pointerEvents: "box-none",
    style: { display: "contents" },
    ...(props.onJS && { onGestureHandlerStateChange: props.onJS, onGestureHandlerEvent: props.onJS }),
    ...(props.onUI && { onGestureHandlerReanimatedStateChangeUI: props.onUI, onGestureHandlerReanimatedEventUI: props.onUI }),
    get children() {
      return props.children;
    },
  } as never);
  return node;
}

export function RnghRoot(props: { children: JSX.Element }): JSX.Element {
  const node = createElement("RNGestureHandlerRootView");
  applyProps(node, {
    moduleId: rngh().getModuleId(),
    style: { flex: 1 },
    get children() {
      return props.children;
    },
  } as never);
  return node;
}

const ACTIVE = 4;
const BEGAN = 2;

export function RnghSpike() {
  const x = createUIValue(0);
  const y = createUIValue(0);
  const pan = handler("PanGestureHandler", { dispatchesReanimatedEvents: true });
  const [taps, setTaps] = createSignal(0);
  const tap = handler("TapGestureHandler", {});
  const [log, setLog] = createSignal<string[]>([]);
  const note = (line: string) => {
    console.log(`[RnghSpike] ${line}`);
    setLog((lines) => [line, ...lines].slice(0, 8));
  };

  // In the scroll view: its Native gesture, a horizontal pan, and a tap inside the pan.
  const scroll = handler("NativeViewGestureHandler", { disallowInterruption: true, shouldCancelWhenOutside: false });
  const rowX = createUIValue(0);
  const rowPan = handler("PanGestureHandler", { dispatchesReanimatedEvents: true, activeOffsetXStart: -10, activeOffsetXEnd: 10, failOffsetYStart: -10, failOffsetYEnd: 10 });
  const rowTap = handler("TapGestureHandler", {});
  rngh().configureRelations(rowTap, { waitFor: [], simultaneousHandlers: [], blocksHandlers: [] });
  rngh().flushOperations();
  const rows = Array.from({ length: 30 }, (_, i) => i);

  return (
    <RnghRoot>
      <View style={{ flex: 1, paddingTop: 48, backgroundColor: "white" }}>
        <Text testID="taps" style={{ padding: 8 }}>Taps: {taps()}</Text>
        <Text testID="log" style={{ padding: 8, height: 40 }}>{log()[0] ?? ""}</Text>
        <Detector
          tags={[pan]}
          onUI={(payload: unknown) => {
            "worklet";
            const event = payload as Payload;
            if (event.state === ACTIVE && event.handlerData.translationX !== undefined) {
              x.set(event.handlerData.translationX);
              y.set(event.handlerData.translationY);
            }
            if (event.oldState === ACTIVE) {
              x.set(withSpring(0, { velocity: event.handlerData.velocityX }));
              y.set(withSpring(0, { velocity: event.handlerData.velocityY }));
            }
          }}
        >
          <View testID="box" style={{ margin: 16, width: 120, height: 120, borderRadius: 16, backgroundColor: "#805ad5", transform: [{ translateX: x }, { translateY: y }] }} />
        </Detector>
        <Detector
          tags={[tap]}
          onJS={(event) => {
            if (event.nativeEvent.oldState === ACTIVE) setTaps((n) => n + 1);
          }}
        >
          <View testID="tap" style={{ marginHorizontal: 16, padding: 16, backgroundColor: "#2b6cb0" }}>
            <Text style={{ color: "white" }}>Tap me (JS)</Text>
          </View>
        </Detector>
        <Detector tags={[scroll]}>
          <ScrollHost>
            <Detector
              tags={[rowPan]}
              onUI={(payload: unknown) => {
                "worklet";
                const event = payload as Payload;
                if (event.state === ACTIVE && event.handlerData.translationX !== undefined) rowX.set(event.handlerData.translationX);
                if (event.oldState === ACTIVE) rowX.set(withSpring(0));
              }}
            >
              <View testID="row" style={{ height: 72, backgroundColor: "#e53e3e", transform: [{ translateX: rowX }] }}>
                <Detector
                  tags={[rowTap]}
                  onJS={(event) => {
                    const { state, oldState } = event.nativeEvent;
                    if (state === BEGAN) note("row tap began");
                    else if (oldState === ACTIVE) note("row tap PRESSED");
                    else if (oldState !== undefined && state !== ACTIVE) note(`row tap ended state=${state}`);
                  }}
                >
                  <View testID="rowTap" style={{ margin: 12, height: 48, backgroundColor: "#fbd38d", justifyContent: "center", paddingHorizontal: 8 }}>
                    <Text>Tap, swipe or scroll from here</Text>
                  </View>
                </Detector>
              </View>
            </Detector>
            <For each={rows}>{(i) => <View style={{ height: 48, borderBottomWidth: 1, borderColor: "#e2e8f0", justifyContent: "center", paddingHorizontal: 16 }}><Text>Row {i}</Text></View>}</For>
          </ScrollHost>
        </Detector>
      </View>
    </RnghRoot>
  );
}

/** A bare scroll view (core's ScrollView, minus what this doesn't need). */
function ScrollHost(props: { children: JSX.Element }): JSX.Element {
  const scroll = createElement("RCTScrollView");
  const content = createElement("RCTScrollContentView");
  applyProps(content, { collapsable: false, get children() { return props.children; } } as never);
  applyProps(scroll, { testID: "scroll", style: { flex: 1 }, children: content } as never);
  return scroll;
}
