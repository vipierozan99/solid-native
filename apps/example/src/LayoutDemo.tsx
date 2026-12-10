import { createSignal, For } from "solid-js";
import { ScrollView, Text, View, type ScrollViewNode, type TextLayoutEvent } from "@vipierozan99/solid-native-core";
import type { HostNode } from "@vipierozan99/solid-native-renderer";
import { Button, Row, styles } from "./App";

const ROW = 48;

/**
 * Layout read and scrolling from JS, as RN's refs do (docs/parity.md): a view's place in the
 * window (`measureInWindow`) and in an ancestor (`measureLayout`), a ScrollView's commands
 * (`scrollToEnd`, `scrollTo`, `flashScrollIndicators`), and a Text's lines (`onTextLayout`).
 * The worklet versions, on the UI thread, are in RefsDemo. Launch with `--es screen js-layout`.
 */
export function LayoutDemo() {
  let card!: HostNode;
  let box!: HostNode;
  let list!: ScrollViewNode;
  const [inWindow, setInWindow] = createSignal("not measured");
  const [inCard, setInCard] = createSignal("not measured");
  const [offset, setOffset] = createSignal(0);
  const [lines, setLines] = createSignal("no layout yet");
  const [long, setLong] = createSignal(false);
  const round = (...values: number[]) => values.map(Math.round).join(",");

  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9", padding: 12, gap: 8 }}>
      <View ref={card} testID="layout-card" style={{ padding: 16, backgroundColor: "white", borderRadius: 8 }}>
        <View ref={box} testID="layout-box" style={{ marginLeft: 24, width: 80, height: 40, backgroundColor: "#e07a5f", borderRadius: 6 }} />
      </View>
      <Row>
        <Button testID="layout-measure-window" label="In window" onPress={() => box.measureInWindow((x, y, w, h) => setInWindow(round(x, y, w, h)))} />
        <Button testID="layout-measure-card" label="In card" onPress={() => box.measureLayout(card, (x, y, w, h) => setInCard(round(x, y, w, h)))} />
      </Row>
      <Text testID="layout-in-window">{`window: ${inWindow()}`}</Text>
      <Text testID="layout-in-card">{`card: ${inCard()}`}</Text>

      <Text
        testID="layout-text"
        style={{ width: 200, backgroundColor: "white", padding: 4 }}
        onTextLayout={(event: TextLayoutEvent) => setLines(`${event.nativeEvent.lines.length} lines: ${event.nativeEvent.lines.map((l) => l.text.trim()).join(" | ")}`)}
      >
        {long() ? "A longer text that wraps onto more than one line in two hundred dp" : "Short text"}
      </Text>
      <Button testID="layout-toggle-text" label="Change text" onPress={() => setLong(!long())} />
      <Text testID="layout-lines" style={styles.muted}>{lines()}</Text>

      <Row>
        <Button testID="layout-end" label="To end" onPress={() => list.scrollToEnd({ animated: false })} />
        <Button testID="layout-top" label="To top" onPress={() => list.scrollTo({ y: 0, animated: false })} />
        <Button testID="layout-flash" label="Flash bars" onPress={() => list.flashScrollIndicators()} />
      </Row>
      <Text testID="layout-offset">{`offset ${Math.round(offset())}`}</Text>
      <ScrollView testID="layout-list" ref={list} style={{ flex: 1, backgroundColor: "white" }} onScroll={(event) => setOffset(event.nativeEvent.contentOffset.y)}>
        <For each={Array.from({ length: 30 }, (_, i) => i)}>
          {(i) => (
            <View testID={`layout-row-${i}`} style={{ height: ROW, justifyContent: "center", paddingHorizontal: 16, borderBottomWidth: 1, borderColor: "#eee" }}>
              <Text>{`Row ${i}`}</Text>
            </View>
          )}
        </For>
      </ScrollView>
    </View>
  );
}
