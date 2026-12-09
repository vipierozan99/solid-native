// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
function EditProfile(props: { id: string }) {
  const profile = createMemo(() => api.getProfile(props.id)); // async
  // Changes from elsewhere show up while editing, without losing the edits.
  const poll = setInterval(() => refresh(profile), 30_000);
  onCleanup(() => clearInterval(poll));
  return (
    <Loading fallback={<Spinner />}>
      <ProfileForm id={props.id} profile={profile} />
    </Loading>
  );
}

function ProfileForm(props: { id: string; profile: () => Profile }) {
  const name = createField(() => props.profile().name);
  const bio = createField(() => props.profile().bio);
  const [errors, setErrors] = createSignal<Partial<Record<keyof Profile, string>>>({});
  const [saving, setSaving] = createSignal(false);

  const save = action(async function* () {
    const changes = { name: name.text(), bio: bio.text() };
    name.sent();
    bio.sent();
    await api.updateProfile(props.id, changes); // throws { fields } on a validation error
    yield;
    refresh(props.profile); // the server's version: the fields merge it as above
  });

  const onSave = () => {
    setSaving(true);
    setErrors({});
    save()
      .catch((e) => setErrors(e.fields ?? {}))
      .finally(() => setSaving(false));
  };

  return (
    <View>
      <TextInput {...name.props} placeholder="Name" />
      <Show when={errors().name}>{(e) => <Text style={styles.error}>{e()}</Text>}</Show>
      <Show when={name.conflict()}>
        {(theirs) => (
          <Pressable onPress={name.accept}>
            <Text>Changed elsewhere to "{theirs()}". Use that</Text>
          </Pressable>
        )}
      </Show>

      <TextInput {...bio.props} placeholder="Bio" multiline />

      <Pressable disabled={saving() || !(name.dirty() || bio.dirty())} onPress={onSave}>
        <Text>{saving() ? "Saving…" : "Save"}</Text>
      </Pressable>
      <Pressable onPress={() => (name.reset(), bio.reset())}>
        <Text>Discard</Text>
      </Pressable>
    </View>
  );
}

export {};
