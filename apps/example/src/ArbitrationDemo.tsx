import { createSignal, For } from "solid-js";
import { scheduleOnRN } from "react-native-worklets";
import { Modal, Pressable, ScrollView, Switch, Text, View } from "@vipierozan99/solid-native-core";
import { createUIValue, withSpring } from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import { Button, Row, styles, useScreenTop } from "./App";

/**
 * Built-ins and app gestures in one arbitration (docs/gestures.md): rows of a vertical list,
 * each a horizontal pan holding a pressable and a switch. Tap a row: it presses. Swipe it: it
 * moves, and the press is cancelled. Drag vertically: the list scrolls, and neither presses nor
 * swipes. Text spans press on their own, and a modal's content (its own window) has gestures
 * too. The log is what JS heard. Launch with `--es screen arbitration`.
 */
export function ArbitrationDemo() {
  const top = useScreenTop();
  const [log, setLog] = createSignal<readonly string[]>([]);
  const note = (line: string) => setLog([line, ...log()].slice(0, 4));
  const [modal, setModal] = createSignal(false);

  return (
    <View style={[styles.screen, { paddingTop: top }]}>
      <Text style={styles.title}>Arbitration</Text>
      <View testID="log" style={{ height: 76, marginBottom: 8 }}>
        <For each={log()}>{(line) => <Text style={styles.muted}>{line}</Text>}</For>
      </View>
      <Text testID="spans" style={{ fontSize: 16, marginBottom: 8, color: "#111" }}>
        Read the{" "}
        <Text testID="terms" style={{ color: "#2b6cb0" }} onPress={() => note("pressed the terms")}>
          terms
        </Text>{" "}
        and the{" "}
        <Text testID="privacy" style={{ color: "#2b6cb0" }} onPress={() => note("pressed the privacy policy")}>
          privacy policy
        </Text>
        .
      </Text>
      <Row>
        <Button testID="openModal" label="Modal" onPress={() => setModal(true)} />
      </Row>
      <ScrollView testID="list" style={{ flex: 1 }}>
        <For each={Array.from({ length: 30 }, (_, i) => i)}>{(i) => <SwipeRow index={i} note={note} />}</For>
      </ScrollView>
      <Modal visible={modal()} animationType="slide" onRequestClose={() => setModal(false)}>
        <View style={[styles.screen, { alignItems: "center" }]}>
          <Text style={styles.title}>In a modal</Text>
          <DragCard note={note} />
          <Row>
            <Button testID="closeModal" label="Close" onPress={() => setModal(false)} />
          </Row>
        </View>
      </Modal>
    </View>
  );
}

function SwipeRow(props: { index: number; note: (line: string) => void }) {
  const x = createUIValue(0);
  const [on, setOn] = createSignal(false);
  const swiped = () => props.note(`swiped row ${props.index}`);
  const swipe = createPanGesture({
    // Horizontal: a vertical drag fails it, and the list scrolls.
    activeOffsetX: [-10, 10],
    failOffsetY: [-10, 10],
    onUpdate: (event) => {
      "worklet";
      x.set(event.translationX);
    },
    onDeactivate: (event) => {
      "worklet";
      x.set(withSpring(0, { velocity: event.velocityX }));
      scheduleOnRN(swiped);
    },
  });
  return (
    <GestureDetector gesture={swipe}>
      <View style={{ transform: [{ translateX: x }] }}>
        <Pressable
          testID={`row${props.index}`}
          style={({ pressed }) => ({
            height: 56,
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 16,
            borderBottomWidth: 1,
            borderColor: "#e2e8f0",
            backgroundColor: pressed ? "#ebf8ff" : "white",
          })}
          onPress={() => props.note(`pressed row ${props.index}`)}
        >
          <Text style={{ flex: 1 }}>Row {props.index} · tap, swipe or scroll</Text>
          <Switch value={on()} onValueChange={(value) => (setOn(value), props.note(`row ${props.index} switch ${value ? "on" : "off"}`))} />
        </Pressable>
      </View>
    </GestureDetector>
  );
}

function DragCard(props: { note: (line: string) => void }) {
  const x = createUIValue(0);
  const y = createUIValue(0);
  const dropped = () => props.note("dropped the card in the modal");
  const drag = createPanGesture({
    onUpdate: (event) => {
      "worklet";
      x.set(event.translationX);
      y.set(event.translationY);
    },
    onDeactivate: (event) => {
      "worklet";
      x.set(withSpring(0, { velocity: event.velocityX }));
      y.set(withSpring(0, { velocity: event.velocityY }));
      scheduleOnRN(dropped);
    },
  });
  return (
    <GestureDetector gesture={drag}>
      <View
        testID="modalCard"
        style={{ width: 120, height: 120, marginVertical: 24, borderRadius: 16, backgroundColor: "#805ad5", transform: [{ translateX: x }, { translateY: y }] }}
      />
    </GestureDetector>
  );
}
