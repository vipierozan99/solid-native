import { createSignal } from "solid-js";
import { List, Text, View, type ListHandle } from "@vipierozan99/solid-native-core";
import { Button, Row, styles, useScreenTop } from "./App";

interface Item {
  id: number;
  title: string;
  /** 0–3 lines of body text, so rows have different heights. */
  body: string;
  color: string;
}

const COLORS = ["#3182ce", "#38a169", "#d69e2e", "#e53e3e", "#805ad5", "#dd6b20"];
const WORDS = "the list renders only the rows near the screen and reuses their views for the next ones in".split(" ");

function makeItems(from: number, count: number): Item[] {
  return Array.from({ length: count }, (_, k) => {
    const id = from + k;
    const words = (id * 7) % 4 === 0 ? 0 : 6 + ((id * 13) % 23);
    return {
      id,
      title: `Row ${id}`,
      body: Array.from({ length: words }, (_, w) => WORDS[(id + w) % WORDS.length]).join(" "),
      color: COLORS[id % COLORS.length]!,
    };
  });
}

/**
 * The recycling `List` (M5): 10,000 rows of different heights, measured as they appear. More
 * load when the end comes near (onEndReached), and the buttons scroll by index. Launch with
 * `--es screen list`.
 */
export function ListDemo() {
  const top = useScreenTop();
  const [items, setItems] = createSignal(makeItems(0, 10000));
  const [loads, setLoads] = createSignal(0);
  let list!: ListHandle;

  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9" }}>
      <View style={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 8 }}>
        <Text style={styles.title}>Recycling list</Text>
        <Text testID="listState" style={[styles.muted, { marginBottom: 8 }]}>
          {items().length} rows, {loads()} loaded at the end
        </Text>
        <Row>
          <Button testID="top" label="Top" onPress={() => list.scrollToIndex(0)} />
          <Button testID="middle" label="Row 5000" onPress={() => list.scrollToIndex(5000)} />
          <Button testID="end" label="End" onPress={() => list.scrollToIndex(items().length - 1, true)} />
        </Row>
      </View>
      <List
        testID="list"
        style={{ flex: 1 }}
        each={items()}
        key={(item) => item.id}
        estimatedItemHeight={64}
        ref={(handle) => (list = handle)}
        onEndReached={() => {
          setLoads(loads() + 1);
          setItems([...items(), ...makeItems(items().length, 2000)]);
        }}
      >
        {(item) => (
          <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: "#e2e8f0", backgroundColor: "white" }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, marginRight: 12, backgroundColor: item().color }} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "600", color: "#111" }}>{item().title}</Text>
              {item().body ? <Text style={{ fontSize: 14, color: "#4a5568", marginTop: 2 }}>{item().body}</Text> : null}
            </View>
          </View>
        )}
      </List>
    </View>
  );
}
