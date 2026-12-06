import { createSignal, For, onCleanup, Show } from "solid-js";
import { Pressable, Text, View } from "@solid-native/core";
import {
  FadeIn,
  FadeInLeft,
  FadeOut,
  FadeOutRight,
  LinearTransition,
  ZoomIn,
  type TransitionBuilder,
} from "@solid-native/animated";

/**
 * Transitions (docs/transitions.md): `layout`, `entering`, `exiting` and `sharedTransitionTag`.
 * Tabs: a list whose rows enter, exit and move; an accordion (frame vs position mode); a grid of
 * tiles that open into a detail view with shared transitions.
 *
 * `scenario` (`--es scenario list|accordion|shared`) opens that tab and drives it from a timer,
 * for device checks; logs go to logcat as `[Transitions] ...`. `list:manual` (and so on) opens the
 * tab without the timer.
 */
export function TransitionsDemo(props: { scenario?: string }) {
  const [name, variant] = (props.scenario ?? "list").split(":");
  const [tab, setTab] = createSignal(name!);
  const auto = !!props.scenario && !variant?.startsWith("manual");
  return (
    <View style={{ flex: 1, backgroundColor: "white", paddingTop: 48 }}>
      <View style={{ flexDirection: "row", paddingHorizontal: 12, marginBottom: 8 }}>
        <For each={["list", "accordion", "shared"]}>
          {(name) => (
            <Pressable onPress={() => setTab(name)} style={{ marginRight: 8 }}>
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
    </View>
  );
}

const log = (message: string) => console.log(`[Transitions] ${message}`);
const COLORS = ["#e53e3e", "#dd6b20", "#d69e2e", "#38a169", "#319795", "#3182ce", "#805ad5", "#d53f8c"];

function Button(props: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={props.onPress} style={{ backgroundColor: "#2b6cb0", borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8, marginRight: 8 }}>
      <Text style={{ color: "white" }}>{props.title}</Text>
    </Pressable>
  );
}

function every(ms: number, steps: number, step: (i: number) => void) {
  let i = 0;
  const timer = setInterval(() => {
    if (i >= steps) {
      clearInterval(timer);
      log("done");
      return;
    }
    step(i++);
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
        <Button title="Add" onPress={add} />
        <Button title="Remove 2nd" onPress={remove} />
        <Button title="Reverse" onPress={shuffle} />
      </View>
      <For each={items()}>
        {(item) => (
          <View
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
    <View layout={layout} style={{ marginBottom: 10, borderRadius: 8, backgroundColor: "#edf2f7", overflow: "hidden" }}>
      <Pressable onPress={() => toggle(i)} style={{ padding: 14 }}>
        <Text style={{ fontSize: 16, fontWeight: "bold" }}>{title}</Text>
      </Pressable>
      <Show when={open() === i}>
        <View entering={body} style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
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
      <View layout={LinearTransition} style={{ height: 60, borderRadius: 8, backgroundColor: "#a0aec0" }} />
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
            <Pressable onPress={() => setSelected(i)} style={{ width: "33%", padding: 4 }}>
              <View sharedTransitionTag={`tile-${i}`} style={{ height: 100, borderRadius: 8, backgroundColor: COLORS[i] }} />
            </Pressable>
          )}
        </For>
      </View>
      <Show when={selected() !== null}>
        <View entering={FadeIn} exiting={FadeOut} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "white" }}>
          <Pressable onPress={() => setSelected(null)} style={{ flex: 1 }}>
            <View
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
