import { createSignal, For, onCleanup } from "solid-js";
import BackHandler from "react-native/Libraries/Utilities/BackHandler";
import { Pressable, ScrollView, Text, View } from "@solid-native/core";
import type { JSX } from "@solid-native/renderer";
import { App, Button, Row, styles } from "./App";
import { ComponentsDemo } from "./ComponentsDemo";
import { KitDemo } from "./KitDemo";
import { StylesDemo } from "./StylesDemo";
import { ApisDemo } from "./ApisDemo";
import { AnimatedDemo } from "./AnimatedDemo";
import { GesturesDemo } from "./GesturesDemo";
import { SwipeDemo } from "./SwipeDemo";
import { ArbitrationDemo } from "./ArbitrationDemo";
import { MotionDemo } from "./MotionDemo";
import { SheetDemo } from "./SheetDemo";
import { GalleryDemo } from "./GalleryDemo";
import { TransitionsDemo } from "./TransitionsDemo";
import { TextInputDemo } from "./TextInputDemo";
import { KeyboardDemo } from "./KeyboardDemo";
import { ListDemo } from "./ListDemo";
import { StackDemo } from "./StackDemo";
import { ConsoleDemo } from "./ConsoleDemo";
import { FetchDemo } from "./FetchDemo";
import { MountChecks } from "./MountChecks";
import { Bench } from "./Bench";
import { UISpike } from "./UISpike";
import { SameFrame } from "./SameFrame";
import { RegistryLeak } from "./RegistryLeak";
import { BoxesBench } from "./BoxesBench";

export interface Demo {
  /** Also its `--es screen` name. */
  id: string;
  title: string;
  /** What it shows, and which APIs. */
  detail: string;
  render: () => JSX.Element;
}

/** Every feature's demo, grouped. Each screen can also be launched alone with `--es screen <id>`. */
export const DEMOS: { group: string; demos: Demo[] }[] = [
  {
    group: "Core (@solid-native/core)",
    demos: [
      {
        id: "basics",
        title: "Basics",
        detail: "Counter with taps and long press, a keyed list (For), async data (Loading, isPending)",
        render: () => <App />,
      },
      {
        id: "components",
        title: "Components",
        detail: "Nested text spans, Pressable's pressed state and events, horizontal ScrollView",
        render: () => <ComponentsDemo />,
      },
      {
        id: "styles",
        title: "Styles",
        detail: "The style keys RN converts in JS: boxShadow, filter, gradients, transform strings, transformOrigin, aspectRatio, fontVariant",
        render: () => <StylesDemo />,
      },
      {
        id: "apis",
        title: "APIs",
        detail: "Alert, Linking, Share, Vibration, ToastAndroid, PermissionsAndroid, AppState from core; windowDimensions, fontScale and colorScheme as signals",
        render: () => <ApisDemo />,
      },
      {
        id: "kit",
        title: "Component kit",
        detail: "Switch, ActivityIndicator, Image, StatusBar, Modal, SafeAreaView, KeyboardAvoidingView, pull to refresh",
        render: () => <KitDemo />,
      },
      {
        id: "textinput",
        title: "Text input",
        detail: "Native-owned text; format on the UI thread (uppercase code, phone mask); commands; a growing multiline with key presses and a selection prop",
        render: () => <TextInputDemo />,
      },
      {
        id: "keyboard",
        title: "Keyboard",
        detail: "The keyboard as UI values: a chat input that moves with it frame by frame (KeyboardAvoidingView below a KeyboardProvider), a button riding its height, a scrim behind the composer fading in with its progress",
        render: () => <KeyboardDemo />,
      },
      {
        id: "list",
        title: "Recycling list",
        detail: "List: 10,000 rows of measured heights, views reused as they scroll; onEndReached loads more, scrollToIndex",
        render: () => <ListDemo />,
      },
    ],
  },
  {
    group: "Navigation (@solid-native/navigation)",
    demos: [
      {
        id: "stack",
        title: "Native stack",
        detail: "react-native-screens' native stack: push, pop, a modal, the native header and its colors, setOptions; Android's Back pops",
        render: () => <StackDemo />,
      },
    ],
  },
  {
    group: "Data and debugging",
    demos: [
      {
        id: "fetch",
        title: "Fetch",
        detail: "Network requests with Solid 2's async: search as you type (isPending, latest), errors (Errored, reset, refresh), an optimistic like (action, createOptimistic); all in DevTools' Network tab",
        render: () => <FetchDemo />,
      },
      {
        id: "console",
        title: "Console",
        detail: "Logs for DevTools' Console: objects, warn/error, table, group, time, count; a debugger pause, a thrown error, a Solid dev warning",
        render: () => <ConsoleDemo />,
      },
    ],
  },
  {
    group: "UI thread (@solid-native/animated)",
    demos: [
      {
        id: "animated",
        title: "UI values",
        detail: "createUIValue, createUIMemo, toUI, toJS, colors, withSpring, withTiming; keeps running while JS is blocked",
        render: () => <AnimatedDemo />,
      },
      {
        id: "gestures",
        title: "Scroll and pan",
        detail: "onScrollUI collapsing header, a pan gesture that springs back with its velocity, and one inside the list that wins over its scroll",
        render: () => <GesturesDemo />,
      },
      {
        id: "swipe",
        title: "Swipe rows",
        detail: "A horizontal pan gesture (failOffsetY) in a vertical list: open on Delete, or swipe out and remove the row from JS",
        render: () => <SwipeDemo />,
      },
      {
        id: "arbitration",
        title: "Arbitration",
        detail: "Presses, a switch and swipes in a scrolling list, pressable text spans, a pan in a modal: one gesture system",
        render: () => <ArbitrationDemo />,
      },
      {
        id: "motion",
        title: "Motion",
        detail: "Loaders from withRepeat, withSequence and withDelay; a card flung with withDecay, clamped to its box",
        render: () => <MotionDemo />,
      },
      {
        id: "sheet",
        title: "Bottom sheet",
        detail: "A pan gesture with snap points and springs, a backdrop dimmed by a UI memo, and the snap index sent to JS with toJS",
        render: () => <SheetDemo />,
      },
      {
        id: "gallery",
        title: "Animation gallery",
        detail: "Easing curves side by side, spring presets, colors through withTiming and interpolateColor; all keep going with JS blocked",
        render: () => <GalleryDemo />,
      },
      {
        id: "transitions",
        title: "Transitions",
        detail: "layout, entering and exiting props on a list and an accordion; tiles that open with sharedTransitionTag",
        render: () => <TransitionsDemo />,
      },
    ],
  },
  {
    group: "Checks and measurements",
    demos: [
      {
        id: "mounts",
        title: "Mount checks",
        detail: "One commit and one mount per task (architecture §9.2); read with commit logging on",
        render: () => <MountChecks />,
      },
      {
        id: "boxes",
        title: "Animation benchmark",
        detail: "N boxes, each with its own UI-thread animation; pick N. The Reanimated version is in the React app (pnpm bench:boxes)",
        render: () => <BoxesPicker />,
      },
      {
        id: "bench",
        title: "Renderer benchmark",
        detail: "Creates, updates and clears 1,000 rows and more, 30 runs each; timings go to logcat (pnpm bench reads them)",
        render: () => <Bench />,
      },
      {
        id: "ui",
        title: "UI-thread spike",
        detail: "M3's first check: a box moved from the UI thread while JS is busy",
        render: () => <UISpike />,
      },
      {
        id: "frame",
        title: "Same-frame check",
        detail: "A JS change and the UI value derived from it land in one frame; the native sampler that checks it only runs when launched with --es screen frame",
        render: () => <SameFrame />,
      },
      {
        id: "leak",
        title: "Registry growth",
        detail: "Mounts and removes 1,000 boxes with UI values per round, timing a JS commit as it goes",
        render: () => <RegistryLeak />,
      },
    ],
  },
];

export function findDemo(id: string | undefined): Demo | undefined {
  for (const { demos } of DEMOS) for (const demo of demos) if (demo.id === id) return demo;
  return undefined;
}

/**
 * The example app's home: a menu of every demo. A demo opened here gets a "Playground" button
 * to come back, and Android's Back does the same.
 */
export function Playground(props: { initial?: Demo }) {
  const [open, setOpen] = createSignal<Demo | null>(props.initial ?? null);
  // Built when first shown: a demo launched directly (pnpm bench times "basics" starting up)
  // doesn't pay for the menu.
  const [menuBuilt, setMenuBuilt] = createSignal(!props.initial);
  const back = () => {
    setMenuBuilt(true);
    setOpen(null);
  };
  const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
    if (!open()) return false;
    back();
    return true;
  });
  onCleanup(() => subscription.remove());

  return (
    <View style={{ flex: 1 }}>
      {/* Kept mounted while a demo is open, so coming back finds it scrolled where it was. */}
      <View style={{ flex: 1, display: open() ? "none" : "flex" }}>{menuBuilt() ? <Menu onOpen={setOpen} /> : null}</View>
      {(() => {
        const demo = open();
        return demo ? <Opened demo={demo} onBack={back} /> : null;
      })()}
    </View>
  );
}

function Menu(props: { onOpen: (demo: Demo) => void }) {
  return (
    <ScrollView testID="playground" style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ paddingTop: 56, paddingHorizontal: 16, paddingBottom: 32 }}>
      <Text style={styles.title}>Solid Native playground</Text>
      <For each={DEMOS}>
        {(group) => (
          <View style={{ marginBottom: 16 }}>
            <Text style={[styles.sectionTitle, { marginLeft: 4 }]}>{group.group}</Text>
            <View style={{ backgroundColor: "white", borderRadius: 12, overflow: "hidden" }}>
              <For each={group.demos}>
                {(demo) => (
                  <Pressable
                    testID={`open-${demo.id}`}
                    onPress={() => props.onOpen(demo)}
                    style={({ pressed }) => ({
                      padding: 16,
                      borderBottomWidth: 1,
                      borderColor: "#eef1f5",
                      backgroundColor: pressed ? "#eef1f5" : "white",
                    })}
                  >
                    <Text style={{ fontSize: 17, fontWeight: "600", color: "#111", marginBottom: 4 }}>{demo.title}</Text>
                    <Text style={styles.muted}>{demo.detail}</Text>
                  </Pressable>
                )}
              </For>
            </View>
          </View>
        )}
      </For>
      <Text style={[styles.muted, { fontSize: 12 }]}>
        {"Each screen also opens directly with --es screen <id>: "}{DEMOS.flatMap((g) => g.demos.map((d) => d.id)).join(", ")}.
        {" JSI call costs only opens that way (--es screen jsi): it leaves tens of thousands of preallocated native views behind, too many for the rest of a session."}
      </Text>
    </ScrollView>
  );
}

function Opened(props: { demo: Demo; onBack: () => void }) {
  return (
    <View style={{ flex: 1 }}>
      {props.demo.render()}
      <Pressable
        testID="back"
        onPress={() => props.onBack()}
        style={({ pressed }) => ({
          position: "absolute",
          // Clear of the status bar and of the demos' top rows of buttons.
          bottom: 28,
          left: 12,
          paddingVertical: 4,
          paddingHorizontal: 10,
          borderRadius: 12,
          backgroundColor: pressed ? "#1b3352" : "#2c4f7cdd",
        })}
      >
        <Text style={{ color: "white", fontSize: 13, fontWeight: "600" }}>‹ Playground</Text>
      </Pressable>
    </View>
  );
}

/** The animation benchmark's box count, then the boxes. */
function BoxesPicker() {
  const [count, setCount] = createSignal(0);
  return (
    <View style={{ flex: 1 }}>
      {(() => {
        const n = count();
        if (n) return <BoxesBench n={String(n)} />;
        return (
          <View style={{ flex: 1, paddingTop: 56, paddingHorizontal: 16, backgroundColor: "#f6f7f9" }}>
            <Text style={styles.title}>Animation benchmark</Text>
            <Text style={[styles.muted, { marginBottom: 12 }]}>
              How many boxes? On the emulator, 400 still holds 60 fps; 1,600 runs at about 25.
            </Text>
            <Row>
              <For each={[50, 200, 400, 800, 1600]}>{(n) => <Button testID={`boxes-${n}`} label={String(n)} onPress={() => setCount(n)} />}</For>
            </Row>
          </View>
        );
      })()}
    </View>
  );
}
