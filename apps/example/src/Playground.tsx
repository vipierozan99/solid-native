import { createSignal, For, Show } from "solid-js";
import { Pressable, ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import {
  Stack,
  useNavigation,
  type ScreenOptions,
} from "@vipierozan99/solid-native-navigation";
import { App, Button, Row, ScreenTop, styles, useScreenTop } from "./App";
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
import { ListsDemo } from "./ListsDemo";
import { DrawerDemo } from "./DrawerDemo";
import { GalleryDemo } from "./GalleryDemo";
import { TransitionsDemo } from "./TransitionsDemo";
import { LayoutDemo } from "./LayoutDemo";
import { RefsDemo } from "./RefsDemo";
import { TextInputDemo } from "./TextInputDemo";
import { KeyboardDemo } from "./KeyboardDemo";
import { ListDemo } from "./ListDemo";
import { SkiaDemo } from "./SkiaDemo";
import { SvgDemo } from "./SvgDemo";
import { StackDemo } from "./StackDemo";
import { TabsDemo } from "./TabsDemo";
import { ConsoleDemo } from "./ConsoleDemo";
import { FetchDemo } from "./FetchDemo";
import { MountChecks } from "./MountChecks";
import { FocusDemo } from "./FocusDemo";
import { App as TodoApp } from "./todo/TodoApp";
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
  /** Its screen's options in the playground's stack, over the defaults (a title, the header). */
  options?: ScreenOptions;
}

/** Every feature's demo, grouped. Each screen can also be launched alone with `--es screen <id>`. */
export const DEMOS: { group: string; demos: Demo[] }[] = [
  {
    group: "Core (@vipierozan99/solid-native-core)",
    demos: [
      {
        id: "basics",
        title: "Basics",
        detail:
          "Counter with taps and long press, a keyed list (For), async data (Loading, isPending)",
        render: () => <App />,
      },
      {
        id: "components",
        title: "Components",
        detail:
          "Nested text spans, Pressable's pressed state and events, horizontal ScrollView",
        render: () => <ComponentsDemo />,
      },
      {
        id: "styles",
        title: "Styles",
        detail:
          "The style keys RN converts in JS: boxShadow, filter, gradients, transform strings, transformOrigin, aspectRatio, fontVariant",
        render: () => <StylesDemo />,
      },
      {
        id: "apis",
        title: "APIs",
        detail:
          "Alert, Linking, Share, Vibration, ToastAndroid, PermissionsAndroid, AppState from core; windowDimensions, fontScale and colorScheme as signals",
        render: () => <ApisDemo />,
      },
      {
        id: "kit",
        title: "Component kit",
        detail:
          "Switch, ActivityIndicator, Image, StatusBar, Modal, SafeAreaView, KeyboardAvoidingView, pull to refresh",
        render: () => <KitDemo />,
      },
      {
        id: "textinput",
        title: "Text input",
        detail:
          "Native-owned text; format on the UI thread (uppercase code, phone mask); commands; a growing multiline with key presses and a selection prop",
        render: () => <TextInputDemo />,
      },
      {
        id: "keyboard",
        title: "Keyboard",
        detail:
          "The keyboard as UI values: a chat input that moves with it frame by frame (KeyboardAvoidingView below a KeyboardProvider), a button riding its height, a scrim behind the composer fading in with its progress",
        render: () => <KeyboardDemo />,
      },
      {
        id: "list",
        title: "Recycling list",
        detail:
          "List: 10,000 rows of measured heights, views reused as they scroll; onEndReached loads more, scrollToIndex",
        render: () => <ListDemo />,
      },
      {
        id: "svg",
        title: "SVG",
        detail:
          "shapes, a gradient and text on react-native-svg's native views; a ring that fills with a UI value",
        render: () => <SvgDemo />,
      },
      {
        id: "skia",
        title: "Skia",
        detail:
          "Skia drawing on react-native-skia's native view: shapes, effects, text; a dot and a path animated on the UI thread",
        render: () => <SkiaDemo />,
      },
    ],
  },
  {
    group: "Navigation (@vipierozan99/solid-native-navigation)",
    demos: [
      {
        id: "stack",
        title: "Native stack",
        detail:
          "react-native-screens' native stack: push, pop, a modal, the native header and its colors, setOptions; Android's Back pops",
        render: () => <StackDemo />,
        // Its own stack's header has the back arrow out (Android shows it on a nested stack's
        // first screen while the outer one can go back).
        options: { headerShown: false },
      },
      {
        id: "tabs",
        title: "Native tabs",
        detail:
          "Material bottom tabs with icons and a badge; the inbox stack inside a tab; Back and reselect; deep links into a tab's stack",
        render: () => <TabsDemo />,
        options: { headerShown: false },
      },
    ],
  },
  {
    group: "Data and debugging",
    demos: [
      {
        id: "fetch",
        title: "Fetch",
        detail:
          "Network requests with Solid 2's async: search as you type (isPending, latest), errors (Errored, reset, refresh), an optimistic like (action, createOptimistic); all in DevTools' Network tab",
        render: () => <FetchDemo />,
      },
      {
        id: "console",
        title: "Console",
        detail:
          "Logs for DevTools' Console: objects, warn/error, table, group, time, count; a debugger pause, a thrown error, a Solid dev warning",
        render: () => <ConsoleDemo />,
      },
    ],
  },
  {
    group: "UI thread (@vipierozan99/solid-native-animated)",
    demos: [
      {
        id: "animated",
        title: "UI values",
        detail:
          "createUIValue, createUIMemo, toUI, toJS, colors, withSpring, withTiming; keeps running while JS is blocked",
        render: () => <AnimatedDemo />,
      },
      {
        id: "gestures",
        title: "Scroll and pan",
        detail:
          "onScrollUI collapsing header, a pan gesture that springs back with its velocity, and one inside the list that wins over its scroll",
        render: () => <GesturesDemo />,
      },
      {
        id: "swipe",
        title: "Swipe rows",
        detail:
          "A horizontal pan gesture (failOffsetY) in a vertical list: open on Delete, or swipe out and remove the row from JS",
        render: () => <SwipeDemo />,
      },
      {
        id: "arbitration",
        title: "Arbitration",
        detail:
          "Presses, a switch and swipes in a scrolling list, pressable text spans, a pan in a modal: one gesture system",
        render: () => <ArbitrationDemo />,
      },
      {
        id: "motion",
        title: "Motion",
        detail:
          "Loaders from withRepeat, withSequence and withDelay; a card flung with withDecay, clamped to its box",
        render: () => <MotionDemo />,
      },
      {
        id: "drawer",
        title: "Drawer",
        detail:
          "A drawer navigator on gestures and UI values, with a native stack in each screen and a menu button in its header",
        render: () => <DrawerDemo />,
        options: { headerShown: false },
      },
      {
        id: "lists",
        title: "List layouts",
        detail:
          "SectionList with sticky headers, a grid, a horizontal list, an inverted chat, and a feed that keeps its place with viewable items",
        render: () => <ListsDemo />,
      },
      {
        id: "sheet",
        title: "Bottom sheet",
        detail:
          "A pan gesture with snap points and springs, a backdrop dimmed by a UI memo, and the snap index sent to JS with toJS",
        render: () => <SheetDemo />,
      },
      {
        id: "gallery",
        title: "Animation gallery",
        detail:
          "Easing curves side by side, spring presets, colors through withTiming and interpolateColor; all keep going with JS blocked",
        render: () => <GalleryDemo />,
      },
      {
        id: "transitions",
        title: "Transitions",
        detail:
          "layout, entering and exiting props on a list and an accordion; tiles that open with sharedTransitionTag",
        render: () => <TransitionsDemo />,
      },
      {
        id: "refs",
        title: "Refs on the UI thread",
        detail:
          "createScrollOffset fades a bar; a tap gesture's worklet calls scrollTo and measure, with no JS in between",
        render: () => <RefsDemo />,
      },
      {
        id: "js-layout",
        title: "Layout from JS",
        detail: "a ref's measureInWindow and measureLayout, a ScrollView's scrollToEnd and scrollTo, a Text's onTextLayout lines",
        render: () => <LayoutDemo />,
      },
    ],
  },
  {
    group: "Checks and measurements",
    demos: [
      {
        id: "focus",
        title: "Focus and the keyboard",
        detail: "autoFocus on a screen and in a Modal, focus() from a Modal's onShow: the keyboard comes up each time",
        render: () => <FocusDemo />,
      },
      {
        id: "todo",
        title: "The dogfooding todo app",
        detail: "0.0.1's todo app, storage in memory: for the dropped tap after a filter change",
        render: () => <TodoApp />,
      },
      {
        id: "mounts",
        title: "Mount checks",
        detail:
          "One commit and one mount per task (architecture §9.2); read with commit logging on",
        render: () => <MountChecks />,
      },
      {
        id: "boxes",
        title: "Animation benchmark",
        detail:
          "N boxes, each with its own UI-thread animation; pick N. The Reanimated version is in the React app (pnpm bench:boxes)",
        render: () => <BoxesPicker />,
      },
      {
        id: "bench",
        title: "Renderer benchmark",
        detail:
          "Creates, updates and clears 1,000 rows and more, 30 runs each; timings go to logcat (pnpm bench reads them)",
        render: () => <Bench />,
      },
      {
        id: "ui",
        title: "UI-thread spike",
        detail:
          "M3's first check: a box moved from the UI thread while JS is busy",
        render: () => <UISpike />,
      },
      {
        id: "frame",
        title: "Same-frame check",
        detail:
          "A JS change and the UI value derived from it land in one frame; the native sampler that checks it only runs when launched with --es screen frame",
        render: () => <SameFrame />,
      },
      {
        id: "leak",
        title: "Registry growth",
        detail:
          "Mounts and removes 1,000 boxes with UI values per round, timing a JS commit as it goes",
        render: () => <RegistryLeak />,
      },
    ],
  },
];

export function findDemo(id: string | undefined): Demo | undefined {
  for (const { demos } of DEMOS)
    for (const demo of demos) if (demo.id === id) return demo;
  return undefined;
}

type PlaygroundRoutes = { menu: undefined; demo: { id: string } };

/**
 * The example app's home: a native stack (@vipierozan99/solid-native-navigation) with the menu of every demo
 * at the bottom. Each demo is a screen above it, with a native header whose back arrow, like
 * Android's Back, leads to the menu. `initial` (a demo launched with `--es screen <id>`) opens
 * that demo with the menu under it.
 */
export function Playground(props: { initial?: Demo }) {
  return (
    <Stack<PlaygroundRoutes>
      // Deep links (docs/navigation.md): solidexample://demo/<id>, and the rest goes to the demo's
      // own navigators (solidexample://demo/tabs/inbox/message/3).
      linking={{
        prefixes: ["solidexample://"],
        screens: { menu: "", demo: "demo/:id" },
      }}
      initial={
        props.initial
          ? ["menu", { name: "demo", params: { id: props.initial.id } }]
          : "menu"
      }
      screenOptions={{
        headerStyle: { backgroundColor: "#2c4f7c" },
        headerTintColor: "white",
      }}
      screens={{
        menu: { component: Menu, options: { title: "Solid Native" } },
        demo: {
          component: (p) => (
            // Under the header: the demo needn't clear the status bar.
            <ScreenTop value={16}>
              <View testID={`screen-${p.params.id}`} style={{ flex: 1 }}>
                {findDemo(p.params.id)!.render()}
              </View>
            </ScreenTop>
          ),
          options: ({ id }) => {
            const demo = findDemo(id)!;
            return {
              title: demo.title,
              animation: "slide_from_right",
              ...demo.options,
            };
          },
        },
      }}
    />
  );
}

function Menu() {
  const nav = useNavigation<PlaygroundRoutes>();
  // Built when first shown: a demo launched directly (pnpm bench times "basics" starting up)
  // doesn't pay for the menu under it.
  let shown = false;
  const built = () => (shown ||= nav.isFocused());
  return (
    <Show when={built()}>
      <ScrollView
        testID="playground"
        style={{ flex: 1, backgroundColor: "#f6f7f9" }}
        contentContainerStyle={{
          paddingTop: 16,
          paddingHorizontal: 16,
          paddingBottom: 32,
        }}
      >
        <For each={DEMOS}>
          {(group) => (
            <View style={{ marginBottom: 16 }}>
              <Text style={[styles.sectionTitle, { marginLeft: 4 }]}>
                {group.group}
              </Text>
              <View
                style={{
                  backgroundColor: "white",
                  borderRadius: 12,
                  overflow: "hidden",
                }}
              >
                <For each={group.demos}>
                  {(demo) => (
                    <Pressable
                      testID={`open-${demo.id}`}
                      onPress={() => nav.push("demo", { id: demo.id })}
                      style={({ pressed }) => ({
                        padding: 16,
                        borderBottomWidth: 1,
                        borderColor: "#eef1f5",
                        backgroundColor: pressed ? "#eef1f5" : "white",
                      })}
                    >
                      <Text
                        style={{
                          fontSize: 17,
                          fontWeight: "600",
                          color: "#111",
                          marginBottom: 4,
                        }}
                      >
                        {demo.title}
                      </Text>
                      <Text style={styles.muted}>{demo.detail}</Text>
                    </Pressable>
                  )}
                </For>
              </View>
            </View>
          )}
        </For>
        <Text style={[styles.muted, { fontSize: 12 }]}>
          {"Each screen also opens directly with --es screen <id>: "}
          {DEMOS.flatMap((g) => g.demos.map((d) => d.id)).join(", ")}.
          {
            " JSI call costs only opens that way (--es screen jsi): it leaves tens of thousands of preallocated native views behind, too many for the rest of a session."
          }
        </Text>
      </ScrollView>
    </Show>
  );
}

/** The animation benchmark's box count, then the boxes. */
function BoxesPicker() {
  const top = useScreenTop();
  const [count, setCount] = createSignal(0);
  return (
    <View style={{ flex: 1 }}>
      {(() => {
        const n = count();
        if (n) return <BoxesBench n={String(n)} />;
        return (
          <View
            style={{
              flex: 1,
              paddingTop: top,
              paddingHorizontal: 16,
              backgroundColor: "#f6f7f9",
            }}
          >
            <Text style={styles.title}>Animation benchmark</Text>
            <Text style={[styles.muted, { marginBottom: 12 }]}>
              How many boxes? On the emulator, 400 still holds 60 fps; 1,600
              runs at about 25.
            </Text>
            <Row>
              <For each={[50, 200, 400, 800, 1600]}>
                {(n) => (
                  <Button
                    testID={`boxes-${n}`}
                    label={String(n)}
                    onPress={() => setCount(n)}
                  />
                )}
              </For>
            </Row>
          </View>
        );
      })()}
    </View>
  );
}
