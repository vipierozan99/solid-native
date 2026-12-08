import { createSignal, For, onCleanup, Show } from "solid-js";
import { scheduleOnRN } from "react-native-worklets";
import { Pressable, Text, View } from "@vipierozan99/solid-native-core";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import {
  createUIValue,
  withRepeat,
  withTiming,
  FadeIn,
  FadeInLeft,
  FadeOut,
  FadeOutRight,
  Easing,
  Keyframe,
  LinearTransition,
  ZoomIn,
  type LayoutTransition,
  type TransitionBuilder,
} from "@vipierozan99/solid-native-animated";
import { useScreenTop } from "./App";

/**
 * Transitions (docs/transitions.md): `layout`, `entering`, `exiting` and `sharedTransitionTag`.
 * Tabs: a list whose rows enter, exit and move; an accordion (frame vs position mode); a grid of
 * tiles that open into a detail view with shared transitions; a card a drag opens and closes
 * (`LinearTransition.progress`); `presenceMode` side by side; config that has to survive (`config`).
 *
 * `scenario` (`--es scenario list|accordion|shared|interactive|presence|config|keyframes`) opens that tab and drives it from a timer,
 * for device checks; logs go to logcat as `[Transitions] ...`. `list:manual` (and so on) opens the
 * tab without the timer.
 */
export function TransitionsDemo(props: { scenario?: string }) {
  const top = useScreenTop();
  const [name, variant] = (props.scenario ?? "list").split(":");
  const [tab, setTab] = createSignal(name!);
  const auto = !!props.scenario && !variant?.startsWith("manual");
  return (
    <View style={{ flex: 1, backgroundColor: "white", paddingTop: top - 8 }}>
      <View style={{ flexDirection: "row", paddingHorizontal: 12, marginBottom: 8 }}>
        <For each={["list", "accordion", "shared", "interactive", "presence", "config", "keyframes"]}>
          {(name) => (
            <Pressable testID={`tab-${name}`} onPress={() => setTab(name)} style={{ marginRight: 8 }}>
              <Text style={{ padding: 8, color: tab() === name ? "#2b6cb0" : "#4a5568", fontWeight: tab() === name ? "bold" : "normal" }}>
                {name}
              </Text>
            </Pressable>
          )}
        </For>
      </View>
      <Show when={tab() === "list"}>
        <ListTab auto={auto} />
      </Show>
      <Show when={tab() === "accordion"}>
        <AccordionTab auto={auto} />
      </Show>
      <Show when={tab() === "shared"}>
        <SharedTab auto={auto} />
      </Show>
      <Show when={tab() === "interactive"}>
        <InteractiveTab auto={auto} />
      </Show>
      <Show when={tab() === "presence"}>
        <PresenceTab auto={auto} />
      </Show>
      <Show when={tab() === "config"}>
        <ConfigTab auto={auto} />
      </Show>
      <Show when={tab() === "keyframes"}>
        <KeyframesTab auto={auto} />
      </Show>
    </View>
  );
}

const log = (message: string) => console.log(`[Transitions] ${message}`);
const COLORS = ["#e53e3e", "#dd6b20", "#d69e2e", "#38a169", "#319795", "#3182ce", "#805ad5", "#d53f8c"];

function Button(props: { title: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={props.testID} onPress={props.onPress} style={{ backgroundColor: "#2b6cb0", borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8, marginRight: 8 }}>
      <Text style={{ color: "white" }}>{props.title}</Text>
    </Pressable>
  );
}

const solidUI = (globalThis as { nativeModuleProxy?: Record<string, any> }).nativeModuleProxy?.SolidUI as
  | { layoutTransitionStats(): Record<string, number> }
  | undefined;

function every(ms: number, steps: number, step: (i: number) => void) {
  let i = 0;
  const base = solidUI?.layoutTransitionStats();
  const timer = setInterval(() => {
    if (i >= steps) {
      clearInterval(timer);
      const now = solidUI?.layoutTransitionStats();
      if (now && base) log(`stats=${JSON.stringify(Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v - (base[k] ?? 0)])))}`);
      log("done");
      return;
    }
    const n = i;
    step(i++);
    // Animations started by this step, for comparing runs.
    const before = solidUI?.layoutTransitionStats().started ?? 0;
    setTimeout(() => log(`step ${n} started+${(solidUI?.layoutTransitionStats().started ?? 0) - before}`), ms / 2);
  }, ms);
  onCleanup(() => clearInterval(timer));
}

function ListTab(props: { auto: boolean }) {
  let next = 5;
  const [items, setItems] = createSignal([1, 2, 3, 4]);
  const add = () => setItems([next++, ...items()]);
  const remove = () => setItems(items().filter((_, i) => i !== 1));
  const shuffle = () => setItems([...items()].reverse());
  if (props.auto) {
    const actions = [add, remove, shuffle];
    every(1200, 9, (i) => {
      actions[i % 3]!();
      log(`list step ${i} items=${items().join(",")}`);
    });
  }
  return (
    <View style={{ flex: 1, paddingHorizontal: 12 }}>
      <View style={{ flexDirection: "row", marginBottom: 12 }}>
        <Button testID="add" title="Add" onPress={add} />
        <Button testID="remove" title="Remove 2nd" onPress={remove} />
        <Button testID="reverse" title="Reverse" onPress={shuffle} />
      </View>
      <For each={items()}>
        {(item) => (
          <View
            testID={`row-${item}`}
            layout={LinearTransition.springify({ damping: 18, stiffness: 180 })}
            entering={FadeInLeft.duration(250)}
            exiting={FadeOutRight.duration(250)}
            style={{ height: 56, marginBottom: 8, borderRadius: 8, backgroundColor: COLORS[item % COLORS.length], justifyContent: "center", paddingHorizontal: 16 }}
          >
            <Text style={{ color: "white", fontSize: 18 }}>Row {item}</Text>
          </View>
        )}
      </For>
    </View>
  );
}

function AccordionTab(props: { auto: boolean }) {
  const [open, setOpen] = createSignal<number | null>(null);
  const toggle = (i: number) => setOpen(open() === i ? null : i);
  if (props.auto) every(1200, 8, (i) => {
    toggle(i % 4);
    log(`accordion step ${i} open=${open()}`);
  });
  const card = (i: number, title: string, layout: unknown, body: TransitionBuilder) => (
    <View testID={`card-${i}`} layout={layout} style={{ marginBottom: 10, borderRadius: 8, backgroundColor: "#edf2f7", overflow: "hidden" }}>
      <Pressable testID={`card-${i}-header`} onPress={() => toggle(i)} style={{ padding: 14 }}>
        <Text style={{ fontSize: 16, fontWeight: "bold" }}>{title}</Text>
      </Pressable>
      <Show when={open() === i}>
        <View testID={`card-${i}-body`} entering={body} style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
          <View style={{ height: 120, borderRadius: 6, backgroundColor: COLORS[i * 2] }} />
        </View>
      </Show>
    </View>
  );
  return (
    <View style={{ flex: 1, paddingHorizontal: 12 }}>
      {card(0, "Frame (default)", LinearTransition, FadeIn.delay(100))}
      {card(1, "Position only", LinearTransition.position(), FadeIn.delay(100))}
      {card(2, "Spring", LinearTransition.springify(), ZoomIn.springify())}
      {card(3, "Reflow", LinearTransition.reflow(), FadeIn.delay(100))}
      <View testID="accordion-footer" layout={LinearTransition} style={{ height: 60, borderRadius: 8, backgroundColor: "#a0aec0" }} />
    </View>
  );
}

function SharedTab(props: { auto: boolean }) {
  const [selected, setSelected] = createSignal<number | null>(null);
  if (props.auto) every(1500, 6, (i) => {
    setSelected(i % 2 === 0 ? (i / 2) % 6 : null);
    log(`shared step ${i} selected=${selected()}`);
  });
  return (
    <View style={{ flex: 1, paddingHorizontal: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <For each={[0, 1, 2, 3, 4, 5]}>
          {(i) => (
            <Pressable testID={`open-tile-${i}`} onPress={() => setSelected(i)} style={{ width: "33%", padding: 4 }}>
              <View testID={`tile-${i}`} sharedTransitionTag={`tile-${i}`} style={{ height: 100, borderRadius: 8, backgroundColor: COLORS[i] }} />
            </Pressable>
          )}
        </For>
      </View>
      <Show when={selected() !== null}>
        <View entering={FadeIn} exiting={FadeOut} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "white" }}>
          <Pressable testID="close-detail" onPress={() => setSelected(null)} style={{ flex: 1 }}>
            <View
              testID="detail-tile"
              sharedTransitionTag={`tile-${selected()}`}
              sharedTransitionStyle={LinearTransition.springify({ damping: 16 })}
              style={{ height: 320, margin: 16, borderRadius: 16, backgroundColor: COLORS[selected() ?? 0] }}
            />
            <Text style={{ marginHorizontal: 16, fontSize: 22 }}>Tile {selected()}</Text>
          </Pressable>
        </View>
      </Show>
    </View>
  );
}

/**
 * A card a vertical drag opens or closes: the drag's start flips the state (a commit), and the
 * layout transitions of the card and the block below follow the drag's progress instead of a
 * clock. Let go past 40% and it finishes; before, it goes back and the state flips back.
 */
function InteractiveTab(props: { auto: boolean }) {
  const [open, setOpen] = createSignal(false);
  const toggle = () => setOpen(!open());
  const progress = createUIValue(1);
  const transition = LinearTransition.progress(progress);
  const drag = createPanGesture({
    activeOffsetY: [-10, 10],
    failOffsetX: [-10, 10],
    onActivate: () => {
      "worklet";
      progress.set(0);
      scheduleOnRN(toggle);
    },
    onUpdate: (event) => {
      "worklet";
      progress.set(Math.min(Math.abs(event.translationY) / 200, 1));
    },
    onDeactivate: () => {
      "worklet";
      if (progress() > 0.4) progress.set(withTiming(1, { duration: 200 }));
      else
        progress.set(
          withTiming(0, { duration: 200 }, (finished) => {
            "worklet";
            if (finished) scheduleOnRN(toggle);
          }),
        );
    },
  });
  if (props.auto) {
    // Like a drag: progress to 0 and flip, then a slow progress to 1, checked halfway.
    every(2500, 4, (i) => {
      progress.set(0);
      toggle();
      setTimeout(() => progress.set(withTiming(1, { duration: 1500 })), 100);
      log(`interactive step ${i} open=${open()}`);
    });
  }
  return (
    <View style={{ flex: 1, paddingHorizontal: 12 }}>
      <Text style={{ marginBottom: 8, color: "#4a5568" }}>Drag the card up or down</Text>
      <GestureDetector gesture={drag}>
        <View
          testID="drag-card"
          layout={transition}
          style={{ height: open() ? 320 : 100, borderRadius: 12, backgroundColor: "#3182ce", padding: 16, overflow: "hidden" }}
        >
          <Text style={{ color: "white", fontSize: 20 }}>{open() ? "Open" : "Closed"}</Text>
        </View>
      </GestureDetector>
      <View testID="drag-below" layout={transition} style={{ marginTop: 12, height: 80, borderRadius: 12, backgroundColor: "#a0aec0" }} />
    </View>
  );
}

/** The same swap in three parents, one per `presenceMode`: the exit leaves at once, stays, or goes first. */
function PresenceTab(props: { auto: boolean }) {
  const [n, setN] = createSignal(0);
  const next = () => setN(n() + 1);
  if (props.auto) every(1500, 4, (i) => {
    next();
    log(`presence step ${i} n=${n()}`);
  });
  const column = (mode: "popLayout" | "sync" | "wait") => (
    <View style={{ flex: 1, marginRight: 6 }}>
      <Text style={{ marginBottom: 6, fontWeight: "bold" }}>{mode}</Text>
      <View presenceMode={mode} style={{ backgroundColor: "#edf2f7", borderRadius: 8, padding: 6, minHeight: 200 }}>
        <Show when={n() + 1} keyed>
          {(k: number) => (
            <View testID={`${mode}-${k}`} entering={FadeIn.duration(500)} exiting={FadeOut.duration(500)} style={{ height: 80, marginBottom: 6, borderRadius: 8, backgroundColor: COLORS[k % COLORS.length], justifyContent: "center", alignItems: "center" }}>
              <Text style={{ color: "white", fontSize: 18 }}>{k}</Text>
            </View>
          )}
        </Show>
        <View testID={`${mode}-footer`} layout={LinearTransition} style={{ height: 30, borderRadius: 6, backgroundColor: "#a0aec0" }} />
      </View>
    </View>
  );
  return (
    <View style={{ flex: 1, paddingHorizontal: 12 }}>
      <View style={{ flexDirection: "row", marginBottom: 12 }}>
        <Button testID="next" title="Next" onPress={next} />
      </View>
      <View style={{ flexDirection: "row" }}>
        {column("popLayout")}
        {column("sync")}
        {column("wait")}
      </View>
    </View>
  );
}

/**
 * Transition config native must not lose (docs/transitions.md, decisions 25 and 26):
 * - A, whose opacity the UI thread animates (so the AnimationBackend's commit hook clones its
 *   props on every React commit), gets its `layout` in a commit of its own, then resizes.
 * - B, a node Solid keeps, resizes (an update without its config), is removed (deleted
 *   natively) and inserted again, then resizes.
 * - C, a View that gets `layout` only after it's built (a spread), then resizes.
 * - D, a Text with `layout`, whose text grows.
 * Each resize starts one transition, and so does D's move when B goes and comes back: the steps
 * log `started+` 0, 0, 1, 1, 1, 1, 1, 0, 1, 1.
 */
function ConfigTab(props: { auto: boolean }) {
  const [config, setConfig] = createSignal<LayoutTransition | undefined>(undefined);
  const [wideA, setWideA] = createSignal(false);
  const [wideB, setWideB] = createSignal(false);
  const [showB, setShowB] = createSignal(true);
  const [configC, setConfigC] = createSignal(false);
  const [wideC, setWideC] = createSignal(false);
  const [longD, setLongD] = createSignal(false);
  const pulse = createUIValue(1);
  pulse.set(withRepeat(withTiming(0.4, { duration: 400 }), -1, true));
  const b = (
    <View testID="b" layout={LinearTransition} style={{ width: wideB() ? 300 : 150, height: 60, borderRadius: 8, backgroundColor: COLORS[5], marginTop: 12 }}>
      <Text style={{ color: "white", padding: 8 }}>B: re-inserted</Text>
    </View>
  );
  const steps = [
    () => setWideA(true),
    () => setConfig(LinearTransition),
    () => setWideA(false),
    () => setWideB(true),
    () => setShowB(false),
    () => setShowB(true),
    () => setWideB(false),
    () => setConfigC(true),
    () => setWideC(true),
    () => setLongD(true),
  ];
  if (props.auto) every(1200, steps.length, (i) => steps[i]!());
  return (
    <View style={{ flex: 1, paddingHorizontal: 12 }}>
      <View style={{ flexDirection: "row", marginBottom: 12 }}>
        <Button testID="config-a" title="Config A" onPress={() => setConfig(config() ? undefined : LinearTransition)} />
        <Button testID="resize-a" title="Resize A" onPress={() => setWideA(!wideA())} />
        <Button testID="toggle-b" title="Toggle B" onPress={() => setShowB(!showB())} />
        <Button testID="resize-b" title="Resize B" onPress={() => setWideB(!wideB())} />
      </View>
      <View style={{ flexDirection: "row", marginBottom: 12 }}>
        <Button testID="config-c" title="Config C" onPress={() => setConfigC(!configC())} />
        <Button testID="resize-c" title="Resize C" onPress={() => setWideC(!wideC())} />
        <Button testID="grow-d" title="Grow D" onPress={() => setLongD(!longD())} />
      </View>
      <View testID="a" layout={config()} style={{ width: wideA() ? 300 : 150, height: 60, borderRadius: 8, backgroundColor: COLORS[0], opacity: pulse }}>
        <Text style={{ color: "white", padding: 8 }}>A: animated, config later</Text>
      </View>
      <Show when={showB()}>{b}</Show>
      <View
        testID="c"
        {...(configC() ? { layout: LinearTransition } : {})}
        style={{ width: wideC() ? 300 : 150, height: 60, borderRadius: 8, backgroundColor: COLORS[3], marginTop: 12 }}
      >
        <Text style={{ color: "white", padding: 8 }}>C: layout later</Text>
      </View>
      <Text testID="d" layout={LinearTransition} style={{ marginTop: 12, fontSize: 18, alignSelf: "flex-start", backgroundColor: "#edf2f7" }}>
        {longD() ? "D: a Text whose text got longer" : "D: a Text"}
      </Text>
    </View>
  );
}

/** `Keyframe` entering and exiting: a spin, a pop and a color through the keyframes. */
function KeyframesTab(props: { auto: boolean }) {
  let next = 1;
  let ended = 0;
  const [items, setItems] = createSignal<number[]>([]);
  const done = (finished: boolean) => {
    ended++;
    log(`keyframes ended finished=${finished} total=${ended}`);
  };
  const enter = new Keyframe({
    0: { opacity: 0, backgroundColor: "#805ad5", transform: [{ rotate: "-180deg" }, { scale: 0.2 }] },
    60: { opacity: 1, transform: [{ rotate: "20deg" }, { scale: 1.15 }], easing: Easing.out(Easing.cubic) },
    100: { backgroundColor: "#38a169", transform: [{ rotate: "0deg" }, { scale: 1 }], easing: Easing.inOut(Easing.quad) },
  })
    .duration(700)
    .withCallback(done);
  const exit = new Keyframe({
    0: { opacity: 1, transform: [{ translateX: 0 }, { scale: 1 }] },
    30: { transform: [{ translateX: -20 }, { scale: 1.05 }] },
    100: { opacity: 0, transform: [{ translateX: 300 }, { scale: 0.6 }], easing: Easing.in(Easing.quad) },
  })
    .duration(500)
    .withCallback(done);
  const add = () => setItems([...items(), next++]);
  const remove = () => setItems(items().slice(1));
  if (props.auto) {
    every(900, 6, (i) => {
      (i < 4 ? add : remove)();
      log(`keyframes step ${i} items=${items().join(",")}`);
    });
  }
  return (
    <View style={{ flex: 1, paddingHorizontal: 12 }}>
      <View style={{ flexDirection: "row", marginBottom: 12 }}>
        <Button testID="add" title="Add" onPress={add} />
        <Button testID="remove" title="Remove first" onPress={remove} />
      </View>
      <For each={items()}>
        {(item) => (
          <View
            testID={`keyframes-${item}`}
            layout={LinearTransition}
            entering={enter}
            exiting={exit}
            style={{ height: 56, marginBottom: 8, borderRadius: 8, backgroundColor: "#38a169", justifyContent: "center", paddingHorizontal: 16 }}
          >
            <Text style={{ color: "white", fontSize: 18 }}>Keyframes {item}</Text>
          </View>
        )}
      </For>
    </View>
  );
}
