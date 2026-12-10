import { createSignal, Match, Switch, untrack } from "solid-js";
import { List, SectionList, Text, View, type ListHandle } from "@vipierozan99/solid-native-core";
import { Button, Row, styles, useScreenTop } from "./App";

type Mode = "sections" | "grid" | "horizontal" | "chat" | "feed";

const COLORS = ["#fed7d7", "#feebc8", "#fefcbf", "#c6f6d5", "#bee3f8", "#e9d8fd"];

const SECTIONS = "ABCDEFGH".split("").map((letter) => ({
  key: letter,
  title: `Section ${letter}`,
  data: Array.from({ length: 8 }, (_, i) => `${letter}${i + 1}`),
}));

/**
 * List's layouts (docs/list.md): sections with sticky headers, a grid, a horizontal list, a chat
 * (inverted), and a feed that keeps its place when posts come in above (maintainVisibleContentPosition),
 * with the viewable items reported. Launch with `--es screen lists`.
 */
export function ListsDemo() {
  const top = useScreenTop();
  const [mode, setMode] = createSignal<Mode>("sections");
  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9", paddingTop: top }}>
      <View style={{ paddingHorizontal: 16 }}>
        <Text style={styles.title}>Lists</Text>
        <Row>
          {(["sections", "grid", "horizontal", "chat", "feed"] as const).map((m) => (
            <Button testID={`mode-${m}`} label={m} onPress={() => setMode(m)} />
          ))}
        </Row>
      </View>
      <Switch>
        <Match when={mode() === "sections"}>
          <SectionList
            testID="sections"
            style={{ flex: 1 }}
            sections={SECTIONS}
            stickySectionHeaders
            sectionHeader={(section) => (
              <View testID={`header-${section().key}`} style={{ backgroundColor: "#2c4f7c", paddingHorizontal: 16, paddingVertical: 8 }}>
                <Text style={{ color: "white", fontWeight: "700" }}>{section().title}</Text>
              </View>
            )}
            separator={() => <View style={{ height: 1, backgroundColor: "#e2e8f0", marginLeft: 16 }} />}
          >
            {(item) => (
              <View style={{ backgroundColor: "white", paddingHorizontal: 16, height: 48, justifyContent: "center" }}>
                <Text testID={`item-${item()}`}>{item()}</Text>
              </View>
            )}
          </SectionList>
        </Match>
        <Match when={mode() === "grid"}>
          <List testID="grid" style={{ flex: 1 }} each={Array.from({ length: 300 }, (_, i) => i)} numColumns={3} itemHeight={110} columnWrapperStyle={{ gap: 8, paddingHorizontal: 8, paddingBottom: 8 }}>
            {(n) => (
              <View style={{ height: 102, borderRadius: 8, backgroundColor: COLORS[n() % COLORS.length], alignItems: "center", justifyContent: "center" }}>
                <Text testID={`cell-${n()}`}>{n()}</Text>
              </View>
            )}
          </List>
        </Match>
        <Match when={mode() === "horizontal"}>
          <List testID="carousel" horizontal style={{ height: 140, flexGrow: 0 }} each={Array.from({ length: 100 }, (_, i) => i)} itemHeight={130}>
            {(n) => (
              <View style={{ width: 120, height: 120, margin: 5, borderRadius: 12, backgroundColor: COLORS[n() % COLORS.length], alignItems: "center", justifyContent: "center" }}>
                <Text testID={`card-${n()}`}>Card {n()}</Text>
              </View>
            )}
          </List>
        </Match>
        <Match when={mode() === "chat"}>
          <Chat />
        </Match>
        <Match when={mode() === "feed"}>
          <Feed />
        </Match>
      </Switch>
    </View>
  );
}

/** Newest message first, at the bottom: an inverted list. */
function Chat() {
  let next = 40;
  const [messages, setMessages] = createSignal(Array.from({ length: 40 }, (_, i) => ({ id: 39 - i, text: `Message ${39 - i}` })));
  return (
    <View style={{ flex: 1 }}>
      <List testID="chat" inverted style={{ flex: 1 }} each={messages()} key={(m) => m.id}>
        {(m) => (
          <View style={{ padding: 8, alignItems: m().id % 2 ? "flex-end" : "flex-start" }}>
            <View style={{ backgroundColor: m().id % 2 ? "#bee3f8" : "white", borderRadius: 12, padding: 10, maxWidth: "75%" }}>
              <Text testID={`msg-${m().id}`}>{m().text}</Text>
            </View>
          </View>
        )}
      </List>
      <Row>
        <Button
          testID="send"
          label="send"
          onPress={() => {
            const id = next++;
            setMessages([{ id, text: `Message ${id}` }, ...messages()]);
          }}
        />
      </Row>
    </View>
  );
}

/**
 * Posts come in above while you read: the one you're on stays put. Pull down to refresh (a new
 * post on top); "center 30" scrolls post 30 to the list's middle (`viewPosition: 0.5`).
 */
function Feed() {
  let newest = 0;
  const [posts, setPosts] = createSignal(Array.from({ length: 50 }, (_, i) => -i));
  const [viewable, setViewable] = createSignal("");
  const [refreshing, setRefreshing] = createSignal(false);
  const [scrolling, setScrolling] = createSignal("idle");
  const refresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setPosts([++newest, ...untrack(posts)]);
      setRefreshing(false);
    }, 600);
  };
  let list!: ListHandle;
  return (
    <View style={{ flex: 1 }}>
      <Row>
        <Button
          testID="prepend"
          label="10 new above"
          onPress={() => {
            const fresh = Array.from({ length: 10 }, () => ++newest).reverse();
            setPosts([...fresh, ...untrack(posts)]);
          }}
        />
        <Button testID="feed-down" label="down" onPress={() => list.scrollToIndex(20)} />
        <Button testID="feed-center" label="center 30" onPress={() => list.scrollToIndex({ index: untrack(posts).indexOf(-30), viewPosition: 0.5, animated: false })} />
      </Row>
      <Text testID="feed-scrolling" style={[styles.muted, { paddingHorizontal: 16 }]}>
        {scrolling()}
      </Text>
      <Text testID="viewable" style={[styles.muted, { paddingHorizontal: 16 }]}>
        Viewable: {viewable()}
      </Text>
      <List
        testID="feed"
        style={{ flex: 1 }}
        each={posts()}
        key={(p) => p}
        maintainVisibleContentPosition
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        onViewableItemsChanged={({ viewableItems }) => setViewable(viewableItems.map((t) => t.item).join(" "))}
        refreshing={refreshing()}
        onRefresh={refresh}
        onScrollBeginDrag={() => setScrolling("dragging")}
        onScrollEndDrag={() => setScrolling("released")}
        onMomentumScrollBegin={() => setScrolling("gliding")}
        onMomentumScrollEnd={() => setScrolling("stopped")}
        ref={list}
      >
        {(p) => (
          <View style={{ margin: 8, padding: 16, borderRadius: 8, backgroundColor: p() > 0 ? "#fefcbf" : "white", height: 50 + (Math.abs(p()) % 3) * 20 }}>
            <Text testID={`post-${p()}`}>Post {p()}</Text>
          </View>
        )}
      </List>
    </View>
  );
}
