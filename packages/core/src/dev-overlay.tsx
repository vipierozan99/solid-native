import { createSignal, For, getOwner, onCleanup, OBSERVE, Show } from "solid-js";
import { devErrors, subscribeDevErrors, type DevError, type StackFrame } from "@vipierozan99/solid-native-renderer";
import { ElementInspector } from "./element-inspector";
import { Pressable } from "./pressable";
import { ScrollView, Text, View } from "./index";

/**
 * The dev error overlay (docs/dx.md), drawn over the app in debug builds: compile errors from
 * Metro, uncaught errors, and render errors the renderer's dev boundaries caught. It clears
 * itself when the next edit is applied; Dismiss hides it until the next error, Reload reloads
 * the bundle. Registered by `@vipierozan99/solid-native-core` with `setDevOverlay`; never in release.
 */
export function DevOverlay() {
  // The overlay is app code too: what it does isn't reported to itself (docs/diagnostics.md).
  const owner = getOwner();
  if (owner) OBSERVE?.exclude(owner);
  const [errors, setErrors] = createSignal<readonly DevError[]>(devErrors());
  // The newest error's id when Dismiss was pressed: one reported after it (ids only grow) shows
  // the overlay again, even if older ones were cleared meanwhile.
  const [dismissedThrough, setDismissedThrough] = createSignal(-1);
  const [index, setIndex] = createSignal(0);
  // Framework frames (Solid, the renderer, node_modules) shown too.
  const [allFrames, setAllFrames] = createSignal(false);
  onCleanup(
    subscribeDevErrors((next) => {
      setErrors(next);
      setIndex(Math.max(0, next.length - 1));
    }),
  );
  const shown = () => errors().some((e) => e.id > dismissedThrough());
  const current = () => errors()[Math.min(index(), errors().length - 1)];

  return (
    <>
      <ElementInspector />
      <Show when={shown()}>
        <View testID="devOverlay" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#1a202c", paddingTop: 48 }}>
          <View style={{ paddingHorizontal: 16, paddingBottom: 12, backgroundColor: KIND_COLOR[current()?.kind ?? "runtime"] }}>
            <Text style={{ color: "white", fontSize: 13, fontWeight: "700", marginTop: 12 }}>
              {KIND_TITLE[current()?.kind ?? "runtime"]}
              {errors().length > 1 ? `  (${index() + 1} of ${errors().length})` : ""}
            </Text>
            <Text testID="devOverlayMessage" style={{ color: "white", fontSize: 16, fontWeight: "600", marginTop: 6 }}>
              {firstLine(current()?.message ?? "")}
            </Text>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            <Text style={{ color: "#e2e8f0", fontSize: 12, fontFamily: "monospace" }}>{rest(current()?.message ?? "")}</Text>
            <Show when={current()?.codeFrame}>
              <Text style={{ color: "#a0aec0", fontSize: 12, fontWeight: "700", marginTop: 16, marginBottom: 4 }}>{current()?.codeFrame?.fileName}</Text>
              {/* Sideways, unwrapped: a code frame's columns line up with its caret. */}
              <ScrollView horizontal style={{ backgroundColor: "#2d3748", borderRadius: 6 }} contentContainerStyle={{ padding: 8 }}>
                <Text testID="devOverlayCodeFrame" style={{ color: "#e2e8f0", fontSize: 11, fontFamily: "monospace" }}>
                  {current()?.codeFrame?.content}
                </Text>
              </ScrollView>
            </Show>
            <Show when={current()?.frames ?? current()?.stack}>
              <Text style={{ color: "#a0aec0", fontSize: 12, fontWeight: "700", marginTop: 16, marginBottom: 4 }}>Stack</Text>
              <Text testID="devOverlayStack" style={{ color: "#a0aec0", fontSize: 11, fontFamily: "monospace" }}>
                {stackText(current(), allFrames())}
              </Text>
              <Show when={collapsedCount(current()) > 0}>
                <Pressable testID="devOverlayFrames" onPress={() => setAllFrames((all) => !all)} style={{ marginTop: 8 }}>
                  <Text style={{ color: "#63b3ed", fontSize: 12 }}>
                    {allFrames() ? "Hide framework frames" : `Show ${collapsedCount(current())} framework frames`}
                  </Text>
                </Pressable>
              </Show>
            </Show>
            <Text style={{ color: "#718096", fontSize: 12, marginTop: 24 }}>
              Fix the code and save: the overlay closes and the app renders again.
            </Text>
          </ScrollView>
          <View style={{ flexDirection: "row", padding: 12, paddingBottom: 32, backgroundColor: "#2d3748" }}>
            <Show when={errors().length > 1}>
              <OverlayButton label="‹" onPress={() => setIndex((i) => (i + errors().length - 1) % errors().length)} />
              <OverlayButton label="›" onPress={() => setIndex((i) => (i + 1) % errors().length)} />
            </Show>
            <View style={{ flex: 1 }} />
            <OverlayButton testID="devOverlayDismiss" label="Dismiss" onPress={() => setDismissedThrough(Math.max(-1, ...errors().map((e) => e.id)))} />
            <OverlayButton testID="devOverlayReload" label="Reload" onPress={reload} />
          </View>
        </View>
      </Show>
    </>
  );
}

function OverlayButton(props: { label: string; testID?: string; onPress: () => void }) {
  return (
    <Pressable
      testID={props.testID}
      onPress={props.onPress}
      style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 10, marginLeft: 8, borderRadius: 8, backgroundColor: pressed ? "#4a5568" : "#3c4657" })}
    >
      <Text style={{ color: "white", fontSize: 15, fontWeight: "600" }}>{props.label}</Text>
    </Pressable>
  );
}

const KIND_TITLE: Record<DevError["kind"], string> = {
  compile: "Compile error",
  runtime: "Uncaught error",
  render: "Render error",
};
const KIND_COLOR: Record<DevError["kind"], string> = {
  compile: "#9b2c2c",
  runtime: "#c53030",
  render: "#c05621",
};

/**
 * The stack: symbolicated frames once Metro has mapped them (the app's own, or every frame), else
 * the raw stack. If every frame is a framework one, they all show.
 */
function stackText(error: DevError | undefined, all: boolean): string {
  if (!error?.frames) return error?.stack ?? "";
  const own = error.frames.filter((f) => !f.collapse);
  return (all || own.length === 0 ? error.frames : own).map(frameText).join("\n");
}

function collapsedCount(error: DevError | undefined): number {
  const frames = error?.frames ?? [];
  const collapsed = frames.filter((f) => f.collapse).length;
  return collapsed === frames.length ? 0 : collapsed;
}

// Metro's columns count from 0; editors', from 1.
const frameText = (f: StackFrame) => `${f.methodName || "?"} (${f.file ?? "?"}:${f.lineNumber ?? "?"}:${f.column == null ? "?" : f.column + 1})`;

const firstLine = (message: string) => message.split("\n")[0]!;
const rest = (message: string) => message.split("\n").slice(1).join("\n").trim();

function reload() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require("react-native/Libraries/Utilities/DevSettings").default as { reload(reason?: string): void }).reload("Dev overlay");
}
