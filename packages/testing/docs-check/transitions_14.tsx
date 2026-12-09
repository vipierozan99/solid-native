// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { FadeInLeft, FadeOutRight, LinearTransition } from "@vipierozan99/solid-native-animated";

<For each={items()}>
  {(item) => (
    <View
      layout={LinearTransition.springify({ damping: 18, stiffness: 180 })}
      entering={FadeInLeft.duration(250)}
      exiting={FadeOutRight.duration(250)}
      style={styles.row}
    >
      <Text>{item.title}</Text>
    </View>
  )}
</For>

export {};
