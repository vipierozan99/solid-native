import { createSignal, For } from "solid-js";
import { scheduleOnRN } from "react-native-worklets";
import { Pressable, ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import { createUIValue, withSpring, withTiming } from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";

/** How far an open row slides, showing its Delete button; dp. */
const OPEN = -96;
/** Released past this (or flung left), the row slides out and is removed. */
const REMOVE_AT = -200;

/**
 * Swipe rows (architecture §13, M3's demo): each row of a vertical list has a horizontal pan
 * gesture (`activeOffsetX`, `failOffsetY`), so vertical drags still scroll the list. Swipe a row left: let go past 48 dp
 * and it stays open on its Delete button; past 200 dp, or flung, it slides out and is removed
 * from the JS list (the animation's callback calls JS with `scheduleOnRN`). Launch with
 * `--es screen swipe`.
 */
export function SwipeDemo() {
  const [rows, setRows] = createSignal(Array.from({ length: 30 }, (_, i) => i));
  const remove = (id: number) => setRows(rows().filter((row) => row !== id));
  return (
    <View style={{ flex: 1, paddingTop: 48, backgroundColor: "white" }}>
      <Text testID="count" style={{ fontSize: 20, padding: 16 }}>
        {rows().length} rows
      </Text>
      <ScrollView testID="list" style={{ flex: 1 }}>
        <For each={rows()}>{(id) => <SwipeRow id={id} onRemove={remove} />}</For>
      </ScrollView>
    </View>
  );
}

function SwipeRow(props: { id: number; onRemove: (id: number) => void }) {
  const x = createUIValue(0);
  const from = createUIValue(0);
  const id = props.id;
  const removeRow = () => props.onRemove(id);
  const swipe = createPanGesture({
    // Horizontal: vertical drags fail it, and scroll the list.
    activeOffsetX: [-10, 10],
    failOffsetY: [-10, 10],
    onActivate: () => {
      "worklet";
      // Picks the row up where it is, open or mid-animation.
      from.set(x());
    },
    onUpdate: (event) => {
      "worklet";
      x.set(Math.min(0, from() + event.translationX));
    },
    onDeactivate: (event) => {
      "worklet";
      const at = x();
      if (at < REMOVE_AT || event.velocityX < -1500) {
        x.set(
          withTiming(-500, { duration: 160 }, (finished) => {
            "worklet";
            if (finished) scheduleOnRN(removeRow);
          }),
        );
      } else {
        const open = at < -48 || event.velocityX < -500;
        x.set(withSpring(open ? OPEN : 0, { velocity: event.velocityX, overshootClamping: true }));
      }
    },
  });

  return (
    <View testID={`row${id}`} style={{ height: 64, backgroundColor: "#e53e3e", overflow: "hidden" }}>
      <Pressable
        testID={`delete${id}`}
        style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: -OPEN, alignItems: "center", justifyContent: "center" }}
        onPress={removeRow}
      >
        <Text style={{ color: "white", fontWeight: "600" }}>Delete</Text>
      </Pressable>
      <GestureDetector gesture={swipe}>
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 16,
            backgroundColor: "white",
            borderBottomWidth: 1,
            borderColor: "#e2e8f0",
            transform: [{ translateX: x }],
          }}
        >
          <Text>Row {id} · swipe left</Text>
        </View>
      </GestureDetector>
    </View>
  );
}
