// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { BottomSheet, type BottomSheetHandle } from "@vipierozan99/solid-native-bottom-sheet";

let sheet!: BottomSheetHandle;
<View style={{ flex: 1 }}>
  <Screen onOpen={() => sheet.snapToIndex(1)} />
  <BottomSheet snapPoints={[64, 280, "85%"]} enablePanDownToClose backdrop onChange={setIndex} ref={(h) => (sheet = h)}>
    <Text>Contents</Text>
  </BottomSheet>
</View>;

export {};
