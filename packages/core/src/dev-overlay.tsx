import { createSignal, getOwner, onCleanup, OBSERVE, Show } from "solid-js";
import { devErrors, devWarningBadge, subscribeDevErrors, type DevError, type StackFrame } from "@solid-native/renderer";
import { ElementInspector } from "./element-inspector";
import { Pressable } from "./pressable";
import { ScrollView, Text, View } from "./index";

/**
 * The dev error overlay (docs/dx.md), drawn over the app in debug builds: compile errors from
 * Metro, uncaught errors, and render errors the renderer's dev boundaries caught. It clears
 * itself when the next edit is applied; Dismiss hides it until the next error, Reload reloads
 * the bundle. Warnings (Solid's diagnostics and Solid Native's, docs/diagnostics.md) don't open
 * it: a badge counts them, and opens them. Registered by `@solid-native/core` with
 * `setDevOverlay`; never in release.
 */
export function DevOverlay() {
  // The overlay is app code too: what it does isn't reported to itself.
  const owner = getOwner();
  if (owner) OBSERVE?.exclude(owner);
  const [entries, setEntries] = createSignal<readonly DevError[]>(devErrors());
  // Off in e2e runs (setDevWarningBadge).
  const [badge, setBadge] = createSignal(devWarningBadge());
  // The newest entry's id when Dismiss was pressed: an error reported after it (ids only grow)
  // shows the overlay again, and a warning the badge, even if older ones were cleared meanwhile.
  const [dismissedThrough, setDismissedThrough] = createSignal(-1);
  // Opened from the warnings badge.
  const [open, setOpen] = createSignal(false);
  const [index, setIndex] = createSignal(0);
  // Framework frames (Solid, the renderer, node_modules) shown too.
  const [allFrames, setAllFrames] = createSignal(false);
  // Errors first, then warnings, each oldest first.
  const items = () => [...entries().filter((e) => e.kind !== "warning"), ...entries().filter((e) => e.kind === "warning")];
  const errorCount = () => entries().filter((e) => e.kind !== "warning").length;
  onCleanup(
    subscribeDevErrors((next) => {
      const before = errorCount();
      setEntries(next);
      setBadge(devWarningBadge());
      // A new error is the one to see; a new warning doesn't move what's shown.
      const after = next.filter((e) => e.kind !== "warning").length;
      if (after > before) setIndex(after - 1);
      if (next.length === 0) setOpen(false);
    }),
  );
  const shown = () => open() || entries().some((e) => e.kind !== "warning" && e.id > dismissedThrough());
  const unseen = () => entries().filter((e) => e.kind === "warning" && e.id > dismissedThrough());
  const newWarnings = () => unseen().length;
  // Blue when they're all advisory.
  const badgeColor = () => (unseen().every((e) => e.advisory) ? KIND_COLOR.advisory : KIND_COLOR.warning);
  const current = () => items()[Math.min(index(), items().length - 1)];
  const kind = () => (current()?.advisory ? "advisory" : (current()?.kind ?? "runtime"));

  return (
    <>
      <ElementInspector />
      <Show when={badge() && !shown() && newWarnings() > 0}>
        <Pressable
          testID="devOverlayWarnings"
          onPress={() => {
            setIndex(errorCount());
            setOpen(true);
          }}
          style={{ position: "absolute", left: 12, bottom: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: badgeColor() }}
        >
          <Text style={{ color: "white", fontSize: 13, fontWeight: "600" }}>{newWarnings() === 1 ? "1 warning" : `${newWarnings()} warnings`}</Text>
        </Pressable>
      </Show>
      <Show when={shown()}>
        <View testID="devOverlay" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#1a202c", paddingTop: 48 }}>
          <View style={{ paddingHorizontal: 16, paddingBottom: 12, backgroundColor: KIND_COLOR[kind()] }}>
            <Text style={{ color: "white", fontSize: 13, fontWeight: "700", marginTop: 12 }}>
              {KIND_TITLE[kind()]}
              {current()?.code ? `  ${current()!.code}` : ""}
              {items().length > 1 ? `  (${index() + 1} of ${items().length})` : ""}
            </Text>
            <Text testID="devOverlayMessage" style={{ color: "white", fontSize: 16, fontWeight: "600", marginTop: 6 }}>
              {firstLine(current()?.message ?? "")}
            </Text>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            <Show when={rest(current()?.message ?? "")}>
              <Text style={{ color: "#e2e8f0", fontSize: 12, fontFamily: "monospace", marginBottom: 12 }}>{rest(current()?.message ?? "")}</Text>
            </Show>
            <Show when={current()?.kind === "warning"}>
              <Text testID="devOverlayWhere" style={{ color: "#a0aec0", fontSize: 12, fontFamily: "monospace" }}>
                {whereText(current())}
              </Text>
            </Show>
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
            <Show when={items().length > 1}>
              <OverlayButton label="‹" onPress={() => setIndex((i) => (i + items().length - 1) % items().length)} />
              <OverlayButton label="›" onPress={() => setIndex((i) => (i + 1) % items().length)} />
            </Show>
            <View style={{ flex: 1 }} />
            <OverlayButton
              testID="devOverlayDismiss"
              label="Dismiss"
              onPress={() => {
                setDismissedThrough(Math.max(-1, ...entries().map((e) => e.id)));
                setOpen(false);
              }}
            />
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

type Kind = DevError["kind"] | "advisory";
const KIND_TITLE: Record<Kind, string> = {
  compile: "Compile error",
  runtime: "Uncaught error",
  render: "Render error",
  warning: "Warning",
  advisory: "Advisory",
};
const KIND_COLOR: Record<Kind, string> = {
  compile: "#9b2c2c",
  runtime: "#c53030",
  render: "#c05621",
  warning: "#b7791f",
  advisory: "#2b6cb0",
};

/**
 * A warning's component path, where it's written, and its docs. The path keeps the components
 * and what it ends in (a binding, `RCTView.style`), not the computations between them; the
 * console has it whole.
 */
function whereText(warning: DevError | undefined): string {
  const lines: string[] = [];
  const path = warning?.ownerPath ?? [];
  const shown = path.filter((name, i) => name.startsWith("<") || i === path.length - 1);
  if (shown.length) lines.push(`in ${shown.join(" › ")}`);
  if (warning?.loc) lines.push(`at ${warning.loc}`);
  if (warning?.url) lines.push(warning.url);
  return lines.join("\n");
}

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
