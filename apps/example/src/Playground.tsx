import { createSignal, For, onCleanup } from "solid-js";
import BackHandler from "react-native/Libraries/Utilities/BackHandler";
import { Pressable, ScrollView, Text, View } from "@solid-native/core";
import type { JSX } from "@solid-native/renderer";
import { App, styles } from "./App";
import { ComponentsDemo } from "./ComponentsDemo";
import { AnimatedDemo } from "./AnimatedDemo";
import { GesturesDemo } from "./GesturesDemo";
import { SwipeDemo } from "./SwipeDemo";
import { MotionDemo } from "./MotionDemo";
import { SheetDemo } from "./SheetDemo";
import { GalleryDemo } from "./GalleryDemo";
import { TextInputDemo } from "./TextInputDemo";
import { MountChecks } from "./MountChecks";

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
        id: "textinput",
        title: "Text input",
        detail: "Native-owned text; format on the UI thread (uppercase code, phone mask); commands; a growing multiline with key presses and a selection prop",
        render: () => <TextInputDemo />,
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
        detail: "onScrollUI collapsing header, a pan that springs back with its velocity, a pan that claims its touch from the list",
        render: () => <GesturesDemo />,
      },
      {
        id: "swipe",
        title: "Swipe rows",
        detail: "pan({ axis: \"x\" }) in a vertical list: open on Delete, or swipe out and remove the row from JS",
        render: () => <SwipeDemo />,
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
        detail: "A pan with snap points and springs, a backdrop dimmed by a UI memo, and the snap index sent to JS with toJS",
        render: () => <SheetDemo />,
      },
      {
        id: "gallery",
        title: "Animation gallery",
        detail: "Easing curves side by side, spring presets, colors through withTiming and interpolateColor; all keep going with JS blocked",
        render: () => <GalleryDemo />,
      },
    ],
  },
  {
    group: "Checks",
    demos: [
      {
        id: "mounts",
        title: "Mount checks",
        detail: "One commit and one mount per task (architecture §9.2); read with commit logging on",
        render: () => <MountChecks />,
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
export function Playground() {
  const [open, setOpen] = createSignal<Demo | null>(null);
  const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
    if (!open()) return false;
    setOpen(null);
    return true;
  });
  onCleanup(() => subscription.remove());

  return (
    <View style={{ flex: 1 }}>
      {(() => {
        const demo = open();
        return demo ? <Opened demo={demo} onBack={() => setOpen(null)} /> : <Menu onOpen={setOpen} />;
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
        Launch-only measurements: --es screen bench, jsi, frame, leak, ui (see docs/benchmark.md and docs/animated.md).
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
