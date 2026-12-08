import { createSignal, For } from "solid-js";
import { Text, View } from "@vipierozan99/solid-native-core";
import { BottomSheet, type BottomSheetHandle } from "@vipierozan99/solid-native-bottom-sheet";
import { Button, Row, styles, useScreenTop } from "./App";

const NAMES: Record<number, string> = { [-1]: "closed", 0: "peek", 1: "half", 2: "open" };

/**
 * @vipierozan99/solid-native-bottom-sheet (docs/bottom-sheet.md): snap points, drag and fling, a backdrop
 * that dims as it opens and closes it when tapped, all on the UI thread. JS hears only the
 * snap point it settles on (`onChange`). Drags and springs don't wait for JS: try it with
 * "Block JS 3 s". Launch with `--es screen sheet`.
 */
export function SheetDemo() {
  const top = useScreenTop();
  const [index, setIndex] = createSignal(0);
  let sheet!: BottomSheetHandle;
  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9" }}>
      <View style={{ paddingTop: top, paddingHorizontal: 16 }}>
        <Text style={styles.title}>Bottom sheet</Text>
        <Text testID="sheetState" style={[styles.muted, { marginBottom: 12 }]}>
          Sheet: {NAMES[index()]} (snap index {index()})
        </Text>
        <Row>
          <Button testID="openHalf" label="Half" onPress={() => sheet.snapToIndex(1)} />
          <Button testID="openFull" label="Open" onPress={() => sheet.expand()} />
          <Button testID="close" label="Close" onPress={() => sheet.close()} />
          <Button
            testID="block"
            label="Block JS 3 s"
            onPress={() => {
              const end = performance.now() + 3000;
              while (performance.now() < end) {
                // The sheet drags and springs on the UI thread.
              }
            }}
          />
        </Row>
        <For each={Array.from({ length: 6 }, (_, i) => i)}>
          {(i) => (
            <View style={{ height: 64, marginTop: 12, borderRadius: 12, backgroundColor: i % 2 ? "#bee3f8" : "#c6f6d5" }} />
          )}
        </For>
      </View>
      <BottomSheet
        testID="bs"
        snapPoints={[64, 280, "85%"]}
        enablePanDownToClose
        backdrop
        onChange={setIndex}
        ref={(handle) => (sheet = handle)}
        style={{ paddingHorizontal: 20 }}
      >
        <Text style={{ fontSize: 20, fontWeight: "600", color: "#111", marginBottom: 8 }}>Drag me</Text>
        <Text style={styles.muted}>
          Snaps to peek, half and open; a flick carries it to the next one; down past peek closes it.
          Tap the dimmed backdrop to close.
        </Text>
        <For each={["Share", "Duplicate", "Move to folder", "Rename", "Delete"]}>
          {(label) => (
            <View style={{ height: 52, justifyContent: "center", borderBottomWidth: 1, borderColor: "#edf2f7" }}>
              <Text style={{ fontSize: 17, color: label === "Delete" ? "#c53030" : "#111" }}>{label}</Text>
            </View>
          )}
        </For>
      </BottomSheet>
    </View>
  );
}
