// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import {
  createSignal, createMemo, createEffect, action,
  isPending, Loading, For, Show,
} from "solid-js";
import { View, Text, TextInput, ScrollView, chain, filter, upperCase } from "@vipierozan99/solid-native-core";
import { createUIValue, createUIMemo, toUI, toJS, withSpring } from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";

export function ContactSearch() {
  const [query, setQuery] = createSignal("");

  // An async memo: while a new query is in flight, the previous results stay on screen.
  const results = createMemo(() => api.searchContacts(query()));
  const count = createMemo(() => results().length);

  // Split effect: the first function tracks, the second applies the side effect.
  createEffect(
    () => count(),
    (n, prev) => {
      if (prev !== undefined && n === 0) console.log("no results");
    },
  );

  const scrollY = createUIValue(0);
  const compact = toUI(() => query().length > 0); // a JS value, delivered with its commit
  const headerHeight = createUIMemo(() => {
    "worklet";
    // scrollY is a dependency only while not compact
    return compact() ? 56 : Math.max(56, 140 - scrollY());
  });

  return (
    <View style={{ flex: 1 }}>
      <View style={{ height: headerHeight }}>
        <Text style={{ fontSize: 22 }}>Contacts</Text>
        <TextInput
          placeholder="Search by code"
          // runs on the UI thread before the text is drawn
          onChangeUI={chain(filter(/[A-Za-z0-9 ]/), upperCase)}
          onChangeText={setQuery}
        />
        <Show when={isPending(() => results())}>
          <Text>Updating…</Text>
        </Show>
      </View>

      <Loading fallback={<Text>Loading contacts…</Text>}>
        <ScrollView onScrollUI={(e) => { "worklet"; scrollY.set(e.contentOffset.y); }}>
          <Text>{count()} results</Text>
          <For each={results()}>{(contact) => <SwipeRow contact={contact} />}</For>
        </ScrollView>
      </Loading>
    </View>
  );
}

// An async action; `refresh(results)` in ContactSearch would revalidate the search after it.
const archive = action(function* (id: string) {
  yield api.archiveContact(id);
});

function SwipeRow(props: { contact: Contact }) {
  const x = createUIValue(0);
  const archived = toJS(createUIMemo(() => x() < -300), false); // UI → JS, at most once per flush

  const pan = createPanGesture({
    activeOffsetX: [-10, 10],
    onUpdate: (e) => { "worklet"; x.set(e.translationX); },
    onDeactivate: (e) => {
      "worklet";
      x.set(withSpring(e.translationX < -120 ? -400 : 0, { velocity: e.velocityX }));
    },
  });
  createEffect(archived, (gone) => { if (gone) archive(props.contact.id); });

  const opacity = createUIMemo(() => { "worklet"; return 1 - Math.min(1, Math.abs(x()) / 300); });

  return (
    <GestureDetector gesture={pan}>
      <View style={{ transform: [{ translateX: x }], opacity }}>
        <Text>{props.contact.name}</Text>
      </View>
    </GestureDetector>
  );
}

export {};
