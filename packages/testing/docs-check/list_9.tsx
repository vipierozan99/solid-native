// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { List, type ListHandle } from "@vipierozan99/solid-native-core";

let list!: ListHandle;
<List
  each={items()}
  key={(item) => item.id}
  estimatedItemHeight={64}
  onEndReached={loadMore}
  ref={(handle) => (list = handle)}
  style={{ flex: 1 }}
>
  {(item, index) => <Row title={item().title} />}
</List>;

list.scrollToIndex(500);

export {};
