// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
function Composer(props: { channel: string }) {
  let input!: TextInputHandle;
  const [text, setText] = createSignal("");
  const [mention, setMention] = createSignal<string | null>(null);

  // Outside state → the input: an explicit effect.
  createEffect(
    () => props.channel,
    (channel) => input.setText(drafts.load(channel)),
  );

  const pick = (user: User) => {
    const { text, selection } = input; // as last seen
    const at = text.lastIndexOf("@", selection.start);
    const insert = `@${user.handle} `;
    input.setText(text.slice(0, at) + insert + text.slice(selection.start), {
      start: at + insert.length,
    });
  };

  return (
    <View>
      <Show when={mention()}>{(query) => <MentionList query={query()} onPick={pick} />}</Show>
      <TextInput
        ref={(h) => (input = h)}
        multiline
        onChangeText={(t) => {
          setText(t);
          setMention(mentionBefore(t, input.selection.start)); // "@vic|" → "vic"
          drafts.save(props.channel, t);
        }}
      />
      <Pressable
        onPress={() => {
          send(props.channel, text());
          input.clear();
        }}
      >
        <Text>Send</Text>
      </Pressable>
    </View>
  );
}

export {};
