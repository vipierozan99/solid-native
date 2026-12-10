import { createSignal } from "solid-js";
import { describe, it } from "vitest";
import * as C from "@vipierozan99/solid-native-core";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import { render } from "@vipierozan99/solid-native-testing";

// Every prop from a signal, as apps pass them: no component reads one in its body outside a
// tracking scope, which Solid's dev build reports (STRICT_READ_UNTRACKED) and the tests fail on.
// A prop read once on purpose (docs/components.md, "Props read once") is read in untrack.
const [n] = createSignal(1);
const [text] = createSignal("a");
const [on] = createSignal(true);
const [style] = createSignal({ padding: 4 });
const [items] = createSignal(["a", "b"]);
const [sections] = createSignal([{ key: "s", title: "S", data: ["a"] }]);

const cases: [string, () => JSX.Element][] = [
  ["View", () => <C.View style={style()} testID={text()} pointerEvents={on() ? "auto" : "none"} />],
  ["Text", () => <C.Text style={style()} numberOfLines={n()}>{text()}</C.Text>],
  ["Pressable", () => <C.Pressable disabled={!on()} onPress={() => {}} hitSlop={n()} style={style()}><C.Text>x</C.Text></C.Pressable>],
  ["Button", () => <C.Button title={text()} disabled={!on()} onPress={() => {}} />],
  ["Switch", () => <C.Switch value={on()} disabled={!on()} onValueChange={() => {}} />],
  ["TextInput", () => <C.TextInput placeholder={text()} editable={on()} maxLength={n() * 10} multiline={!on()} style={style()} />],
  ["Image", () => <C.Image source={{ uri: text() }} style={{ width: n(), height: n() }} />],
  ["ScrollView", () => <C.ScrollView horizontal={!on()} scrollEnabled={on()} contentContainerStyle={style()}><C.Text>x</C.Text></C.ScrollView>],
  ["List", () => <C.List each={items()} horizontal={!on()} inverted={!on()} numColumns={n()} estimatedItemHeight={n() * 20}>{(item) => <C.Text>{item()}</C.Text>}</C.List>],
  ["SectionList", () => <C.SectionList sections={sections()} stickySectionHeaders={on()} sectionHeader={(s) => <C.Text>{s().title}</C.Text>}>{(item) => <C.Text>{item()}</C.Text>}</C.SectionList>],
  ["Modal", () => <C.Modal visible={on()} transparent={on()} onRequestClose={() => {}}><C.Text>x</C.Text></C.Modal>],
  ["ActivityIndicator", () => <C.ActivityIndicator animating={on()} />],
  ["KeyboardAvoidingView", () => <C.KeyboardAvoidingView behavior={on() ? "padding" : "height"} enabled={on()}><C.Text>x</C.Text></C.KeyboardAvoidingView>],
  ["SafeAreaView", () => <C.SafeAreaProvider><C.SafeAreaView edges={on() ? ["top"] : ["bottom"]} style={style()}><C.Text>x</C.Text></C.SafeAreaView></C.SafeAreaProvider>],
  ["StatusBar", () => <C.StatusBar barStyle={on() ? "dark-content" : "light-content"} hidden={!on()} />],
];

describe("props from signals", () => {
  for (const [name, ui] of cases) it(`${name} reads none of them untracked`, () => void render(ui));
});
