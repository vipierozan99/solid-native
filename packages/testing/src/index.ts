import { flush, type DiagnosticEvent } from "solid-js";
import { createComponent, directHandlerName, flattenStyle, muteDevWarnings, processColor, render as renderRoot, type HostNode, type JSX } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, type FakeNode, type JSONNode, type Layout } from "@vipierozan99/solid-native-renderer/testing";
import * as stubs from "@vipierozan99/solid-native-renderer/testing";
import { dumpState, getComponentState, getState, setState, type ComponentState, type StateTarget } from "@vipierozan99/solid-native-renderer/state-access";
import { FakeGestureHandler, State } from "@vipierozan99/solid-native-gestures/testing";
import type { TestUIThread } from "@vipierozan99/solid-native-animated/testing";
import { installTestUILayer, type TestUILayer } from "@vipierozan99/solid-native-core/ui/testing";

/**
 * A Testing Library for Solid Native (docs/testing.md, "Testing an app"): render a component on
 * a fake native side, find its views as a user would (by text, testID, placeholder, label), fire
 * the events native would send, and check what's on the screen.
 *
 *   render(() => <Counter />);
 *   fireEvent.press(screen.getByText("Tap"));
 *   expect(screen.getByTestId("count").text).toBe("1");
 */

const ROOT = 1;

/**
 * A view on the screen, by its native tag. Its props, children and text are read when asked, so
 * they stay current as the app updates it.
 */
export class TestElement {
  constructor(
    /** The view's native tag. */
    readonly tag: number,
  ) {}

  private get node(): FakeNode {
    const node = current().find(this.tag);
    if (!node) throw new Error(`The view (tag ${this.tag}) is no longer on the screen.`);
    return node;
  }

  /** Whether it's still on the screen. */
  get mounted(): boolean {
    return current().find(this.tag) !== undefined;
  }

  /** The native component: `RCTView`, `RCTText`, `AndroidTextInput`, … */
  get type(): string {
    return this.node.viewName;
  }

  /**
   * The props native has: style flattened into them, colors as numbers, handlers as `true`;
   * what the UI thread set (a UI value, an animation's latest frame) over what JS committed.
   */
  get props(): Readonly<Record<string, unknown>> {
    const node = this.node;
    const ui = uiPropsOf(node.tag);
    return ui ? { ...node.props, ...ui } : node.props;
  }

  get children(): TestElement[] {
    return this.node.children.filter((child) => child.viewName !== "RCTRawText").map((child) => new TestElement(child.tag));
  }

  get parent(): TestElement | null {
    const parent = current().parentOf(this.tag);
    return parent ? new TestElement(parent.tag) : null;
  }

  /** All the text in it, nested texts included. */
  get text(): string {
    return textOf(this.node);
  }

  /** The view and what's in it, as plain objects: `{ type, props, children }` (text as strings). */
  toJSON(): JSONNode {
    return toJSON(this.node);
  }
}

function textOf(node: FakeNode): string {
  if (node.viewName === "RCTRawText") return String(node.props.text ?? "");
  // A text input's text is its value, not its children.
  if (node.viewName === "AndroidTextInput") return inputText(node);
  return node.children.map(textOf).join("");
}

/** The names apps write for RN's host views; others print as native names them. */
const COMPONENT_NAMES: Record<string, string> = {
  RCTView: "View",
  RCTText: "Text",
  RCTScrollView: "ScrollView",
  AndroidHorizontalScrollView: "ScrollView",
  RCTScrollContentView: "ScrollContentView",
  AndroidHorizontalScrollContentView: "ScrollContentView",
  AndroidTextInput: "TextInput",
  RCTImageView: "Image",
  AndroidSwitch: "Switch",
  RCTModalHostView: "Modal",
  AndroidSwipeRefreshLayout: "RefreshControl",
  AndroidProgressBar: "ActivityIndicator",
};

const componentName = (viewName: string): string => COMPONENT_NAMES[viewName] ?? viewName;

/**
 * The tree as JSX-like text, as RN Testing Library prints it: what `debug()` and a failed query
 * show. A view's props on its tag, its children inside, and native's own names
 * (`RCTView`) as the components apps write (`View`). Gesture detectors are left out (their
 * children print in their place).
 */
export function formatTree(nodes: JSONNode[], indent = ""): string {
  return nodes
    .map((node) => {
      if (typeof node === "string") return `${indent}${node}`;
      // A gesture's detector: a view the app didn't write, that lays out nothing.
      if (node.type === "RNGestureHandlerDetector") return formatTree(node.children, indent);
      const name = componentName(node.type);
      const props = Object.entries(node.props)
        .filter(([key, value]) => value !== undefined && key !== "collapsable")
        .map(([key, value]) => (value === true ? key : typeof value === "string" ? `${key}="${value}"` : `${key}={${JSON.stringify(value)}}`));
      const open = props.length ? `${name} ${props.join(" ")}` : name;
      if (node.children.length === 0) return `${indent}<${open} />`;
      return `${indent}<${open}>\n${formatTree(node.children, indent + "  ")}\n${indent}</${name}>`;
    })
    .join("\n");
}

/** The whole rendered tree, as `toJSON` gives each view. */
function rootJSON(): JSONNode[] {
  return (current().fabric.root(ROOT) ?? []).map(toJSON);
}

function toJSON(node: FakeNode): JSONNode {
  if (node.viewName === "RCTRawText") return String(node.props.text);
  const props = { ...node.props };
  if (node.viewName === "AndroidTextInput") {
    // What's in the field, as RN's tree shows it: not the bridge's text and event count.
    delete props.text;
    delete props.mostRecentEventCount;
    const value = inputText(node);
    if (value !== "") props.value = value;
  }
  // Colors as the app writes them, not as native's ARGB integers: a snapshot's diff reads.
  for (const key in props) if (COLOR_KEY.test(key) && typeof props[key] === "number") props[key] = hexColor(props[key] as number);
  return { type: node.viewName, props, children: node.children.map(toJSON) };
}

/** A processed color (ARGB, 32 bits) as `#rrggbb`, or `#rrggbbaa` when it isn't opaque. */
function hexColor(argb: number): string {
  const n = argb >>> 0;
  const hex = (v: number) => v.toString(16).padStart(2, "0");
  const alpha = n >>> 24;
  const rgb = `#${hex((n >>> 16) & 255)}${hex((n >>> 8) & 255)}${hex(n & 255)}`;
  return alpha === 255 ? rgb : `${rgb}${hex(alpha)}`;
}

// --- The rendered app -------------------------------------------------------------------------

interface Rendered {
  fabric: FakeFabric;
  gestures: FakeGestureHandler;
  dispose: () => void;
  find(tag: number): FakeNode | undefined;
  parentOf(tag: number): FakeNode | undefined;
  all(): FakeNode[];
}

let rendered: Rendered | null = null;

function current(): Rendered {
  if (!rendered) throw new Error("Nothing is rendered: call render() first.");
  return rendered;
}

function walk(nodes: readonly FakeNode[] | undefined, visit: (node: FakeNode, parent: FakeNode | undefined) => boolean | void, parent?: FakeNode): boolean {
  for (const node of nodes ?? []) {
    if (visit(node, parent) === true) return true;
    if (walk(node.children, visit, node)) return true;
  }
  return false;
}

export interface RenderOptions {
  /**
   * The size every view reports for its layout (`onLayout`, `measure`), in dp. Default 100 × 40:
   * a press checks that the finger is inside the view, so views need a size. The sizes are made
   * up until the test gives one (this, or `fireEvent.layout`), so the touch-target check
   * (`SN_SMALL_TOUCH_TARGET`) is off until then.
   */
  layout?: { width: number; height: number };
  /**
   * A component around the app, as RN Testing Library's: the providers the app's root has
   * (`SafeAreaProvider`, a store's context), for a test that renders one screen.
   */
  wrapper?: (props: { children: JSX.Element }) => JSX.Element;
}

export interface RenderResult extends Queries {
  /** Unmounts the app and clears the screen. `cleanup` does it after each test. */
  unmount(): void;
  /** The screen as plain objects (see `TestElement.toJSON`). */
  toJSON(): JSONNode[];
  /** Prints the screen's tree. */
  debug(): void;
  /**
   * The state of the component a view with this `testID` stands for (`index` picks one of several
   * views, `component` a component by name): its signals, memos and stores, by the names the babel
   * preset gives them (docs/testing.md, "App state"). `null`: state made at a module's top level.
   */
  state(testID: string | null, target?: StateTarget): StateHandle;
}

/** A component's state, by name: `todos`, `createTodos.todos`, or a path in one (`settings.theme`). */
export interface StateHandle {
  /** One value, as plain JSON. */
  get<T = unknown>(name: string): T;
  /** Writes a signal or a store (or a path in one) as its setter would, and commits. A memo can't be set. */
  set(name: string, value: unknown): void;
  /** Every node, with its kind and value, and which component it's in. */
  values(): ComponentState;
  /** The same as text, with the components below. */
  dump(): string;
}

let uiThread: TestUIThread | null = null;
// The UI runtime as this render's test has it: core's layer (TextInput's controller, `on<Event>UI`), with animated's graph when the app has it.
let uiLayer: Pick<TestUILayer, "emit" | "texts" | "applied" | "collected" | "listening"> | null = null;

/**
 * What the UI thread set on each view, by tag (UI values, animations, transitions): on device
 * it's on the screen over what JS committed, so `TestElement.props` shows it too.
 */
const uiProps = new Map<number, Record<string, unknown>>();
let appliedSeen = 0;
let collectedSeen = 0;

function uiPropsOf(tag: number): Record<string, unknown> | undefined {
  if (uiLayer) {
    const take = (updates: { tag: number; props: Record<string, unknown> }[]) => {
      for (const update of updates) uiProps.set(update.tag, { ...uiProps.get(update.tag), ...update.props });
    };
    for (; collectedSeen < uiLayer.collected.length; collectedSeen++) take(uiLayer.collected[collectedSeen]!.updates);
    for (; appliedSeen < uiLayer.applied.length; appliedSeen++) take(uiLayer.applied[appliedSeen]!.updates);
  }
  return uiProps.get(tag);
}

/**
 * Each text input's text as native has it, by tag: what was typed (`changeText`), then what JS
 * wrote over it (a controller's rewrite, `setText`), in order. Native owns the text, so it isn't
 * a prop (docs/textinput.md).
 */
const inputTexts = new Map<number, string>();
let textsSeen = 0;
let commandsSeen = 0;

function syncInputTexts(): void {
  if (!rendered) return;
  // Writes before the input reached the UI thread: a command to native.
  const commands = rendered.fabric.commands;
  for (; commandsSeen < commands.length; commandsSeen++) {
    const [tag, name, args] = commands[commandsSeen]!;
    if (name === "setTextAndSelection" && typeof args[1] === "string") inputTexts.set(tag, args[1]);
  }
  // Writes from the UI thread (null: the text kept, only the selection moved).
  const texts = uiLayer?.texts ?? [];
  for (; textsSeen < texts.length; textsSeen++) {
    const [tag, , text] = texts[textsSeen]!;
    if (text !== null) inputTexts.set(tag, text);
  }
}

function inputText(node: FakeNode): string {
  syncInputTexts();
  return inputTexts.get(node.tag) ?? String(node.props.text ?? "");
}
let animated: { installTestUIThread(): TestUIThread } | null | undefined;

/**
 * Renders `app` on a fresh fake native side, and commits it. Unmounts what the last `render`
 * rendered. `screen` queries the result.
 */
export function render(app: () => JSX.Element, options: RenderOptions = {}): RenderResult {
  // What the test set natively before (the insets) stays: only the last render goes.
  unmountRendered();
  const fabric = new FakeFabric().install();
  const gestures = new FakeGestureHandler(fabric).install();
  // Core's UI-thread layer, always; with @vipierozan99/solid-native-animated, when the app uses
  // it, its UI graph runs on it in the test.
  uiThread = animated ? animated.installTestUIThread() : null;
  uiLayer = uiThread ?? installTestUILayer();
  const size = options.layout ?? { width: 100, height: 40 };
  muteDevWarnings(options.layout ? [] : ["SN_SMALL_TOUCH_TARGET"]);
  // Unset when the render threw.
  let dispose: (() => void) | undefined;
  const state: Rendered = {
    fabric,
    gestures,
    dispose: () => dispose?.(),
    find(tag) {
      let found: FakeNode | undefined;
      walk(fabric.root(ROOT), (node) => (node.tag === tag ? ((found = node), true) : false));
      return found;
    },
    parentOf(tag) {
      let found: FakeNode | undefined;
      walk(fabric.root(ROOT), (node, parent) => (node.tag === tag ? ((found = parent), true) : false));
      return found;
    },
    all() {
      const out: FakeNode[] = [];
      walk(fabric.root(ROOT), (node) => void out.push(node));
      return out;
    },
  };
  rendered = state;
  // A TextInput's focus and blur commands, answered as native does, after the task that sent them.
  const answers: (() => void)[] = [];
  fabric.onCommand = (node, name) => {
    if (node.viewName !== "AndroidTextInput" || (name !== "focus" && name !== "blur")) return;
    answers.push(() => {
      if (current().find(node.tag) !== node) return;
      const text = inputText(node);
      if (name === "focus" && focusedInput !== node.tag) {
        focusedInput = node.tag;
        fabric.dispatchEvent(node, "topFocus", { text });
      } else if (name === "blur" && focusedInput === node.tag) {
        focusedInput = null;
        fabric.dispatchEvent(node, "topEndEditing", { text });
        fabric.dispatchEvent(node, "topBlur", { text });
        if (keyboardShown) moveKeyboard(0);
      }
    });
    if (!fabric.busy) fabric.runTask(() => {});
  };
  // Native shows a mounted modal's window, then sends `topShow` (`onShow`); a safe-area
  // provider reports the window's insets once mounted, when they aren't zero.
  const shownModals = new Set<number>();
  const insetProviders = new Set<number>();
  fabric.onTaskEnd = () => {
    if (rendered !== state) return;
    const nodes = state.all();
    const newly = (set: Set<number>, viewName: string) => {
      const found = nodes.filter((n) => n.viewName === viewName);
      for (const tag of set) if (!found.some((n) => n.tag === tag)) set.delete(tag);
      return found.filter((n) => !set.has(n.tag) && set.add(n.tag));
    };
    for (const modal of newly(shownModals, "RCTModalHostView")) fabric.dispatchEvent(modal, "topShow", {});
    for (const answer of answers.splice(0)) answer();
    const mounted = newly(insetProviders, "RNCSafeAreaProvider");
    if (safeArea.changed) for (const provider of mounted) fabric.dispatchEvent(provider, "topInsetsChange", safeAreaMetrics());
  };
  fabric.runTask(() => {
    const wrapper = options.wrapper;
    dispose = renderRoot(
      wrapper
        ? () =>
            createComponent(wrapper as unknown as (props: { children: JSX.Element }) => HostNode, {
              get children() {
                return app();
              },
            })
        : app,
      ROOT,
    );
  });
  settle();
  for (const node of state.all()) {
    if (node.viewName !== "RCTRawText") fabric.setLayout(node, { x: 0, y: 0, pageX: 0, pageY: 0, ...size } as Layout);
  }
  return {
    ...bind(() => state.all()),
    unmount: cleanup,
    toJSON: () => rootJSON(),
    debug: () => console.log(formatTree(rootJSON())),
    state: (testID, target = {}) => ({
      get: <T,>(name: string) => getState(testID, name, target) as T,
      set: (name, value) => act(() => setState(testID, name, value, target)),
      values: () => getComponentState(testID, target),
      dump: () => dumpState(testID, target),
    }),
  };
}

/** Called by the setup file (`@vipierozan99/solid-native-testing/vitest`) once animated is known to load. */
export function _setAnimated(module: { installTestUIThread(): TestUIThread } | null): void {
  animated = module;
}

/**
 * @vipierozan99/solid-native-animated's test UI thread for this render: run frames (`frames()`), read what
 * the graph applied to each view (`applied`). Null when the app doesn't use animated.
 */
export function getUIThread(): TestUIThread | null {
  return uiThread;
}

let allowed = new Set<string>();

/**
 * Allows dev warnings with these codes in the current test (`"STRICT_READ_UNTRACKED"`,
 * `"SN_INVALID_COLOR"`), or any with none: with the plugin's `diagnostics: "fail"`, a test that
 * raises one it didn't allow fails (docs/diagnostics.md).
 */
export function allowDiagnostics(...codes: string[]): void {
  if (codes.length === 0) allowed.add("*");
  for (const code of codes) allowed.add(code);
}

/** @internal The setup file, after each test: its warnings it didn't allow. Advisory ones never count. */
export function _unexpectedDiagnostics(events: readonly DiagnosticEvent[]): DiagnosticEvent[] {
  const allow = allowed;
  allowed = new Set();
  if (allow.has("*")) return [];
  return events.filter((e) => e.severity !== "info" && !allow.has(String(e.code)));
}

/** Unmounts what `render` rendered. The setup file calls it after each test. */
export function cleanup(): void {
  safeArea.insets = { top: 0, right: 0, bottom: 0, left: 0 };
  safeArea.changed = false;
  unmountRendered();
  if (keyboardShown) {
    keyboardShown = false;
    stubs.DeviceEventEmitter.emit("keyboardDidHide", null);
  }
}

/** Unmounts the last render and forgets what native held for its views. */
function unmountRendered(): void {
  muteDevWarnings([]);
  focusedInput = null;
  tabHosts.clear();
  inputTexts.clear();
  uiProps.clear();
  appliedSeen = 0;
  collectedSeen = 0;
  textsSeen = 0;
  commandsSeen = 0;
  if (!rendered) return;
  const state = rendered;
  rendered = null;
  state.fabric.runTask(() => state.dispose());
}

/** Runs pending Solid updates and the commit they schedule. */
function settle(): void {
  if (rendered) rendered.fabric.runTask(() => flush());
  else flush();
}

/**
 * Runs `work` as one event-loop task (an event handler, a timer), then commits what it
 * changed. `fireEvent` does this already; use it for changes made from the test itself.
 */
export function act<T>(work: () => T): T {
  let result!: T;
  // Logic tested without a screen (a store) has nothing to commit: run and flush.
  const settle = () => {
    if (rendered) rendered.fabric.runTask(() => flush());
    else flush();
  };
  if (!rendered) {
    result = work();
    flush();
  } else {
    rendered.fabric.runTask(() => {
      result = work();
      flush();
    });
  }
  // An async callback (await act(async () => …)): what it writes after an await is flushed and
  // committed once it's done, as RN Testing Library's act.
  if (result !== null && typeof result === "object" && typeof (result as { then?: unknown }).then === "function") {
    return (result as unknown as Promise<unknown>).then((value) => {
      settle();
      return value;
    }) as T;
  }
  return result;
}

// --- Queries ----------------------------------------------------------------------------------

export type TextMatch = string | RegExp;

/** RN Testing Library's default normalizer: trims, and collapses runs of whitespace. */
function normalize(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

/** The running query's text options (`exact`, `normalizer`): matching reads them. Outside a query (a matcher), text is compared as it is. */
const AS_IS: TextMatchOptions = { normalizer: (text) => text };
let matchOptions: TextMatchOptions = AS_IS;

function matches(value: unknown, match: TextMatch): boolean {
  if (typeof value !== "string") return false;
  const text = matchOptions.normalizer!(value);
  if (typeof match !== "string") return match.test(text);
  return matchOptions.exact === false ? text.toLowerCase().includes(match.toLowerCase()) : text === match;
}

type Finder = (nodes: FakeNode[]) => FakeNode[];

const byTestId = (id: TextMatch): Finder => (nodes) => nodes.filter((n) => matches(n.props.testID, id));
const byPlaceholder = (text: TextMatch): Finder => (nodes) => nodes.filter((n) => matches(n.props.placeholder, text));
const byLabel = (text: TextMatch): Finder => (nodes) => nodes.filter((n) => matches(n.props.accessibilityLabel ?? n.props["aria-label"], text));
const byHint = (text: TextMatch): Finder => (nodes) => nodes.filter((n) => matches(n.props.accessibilityHint, text));
const byDisplayValue = (value: TextMatch): Finder => (nodes) => nodes.filter((n) => n.viewName === "AndroidTextInput" && matches(inputText(n), value));
/**
 * Text views whose whole text matches, outermost only (a nested Text is part of its parent's).
 * Not a TextInput's text, as RN Testing Library's: `getByDisplayValue` finds that.
 */
const byText = (text: TextMatch): Finder => (nodes) => {
  const found = nodes.filter((n) => (n.viewName === "RCTText" || n.viewName === "RCTVirtualText") && matches(textOf(n), text));
  const inside = new Set<number>();
  for (const n of found) walk(n.children, (child) => void inside.add(child.tag));
  return found.filter((n) => !inside.has(n.tag));
};

/** How a string matches, as RN Testing Library's. */
export interface TextMatchOptions {
  /** False: a case-insensitive substring matches. Default true: the whole text, exactly. */
  exact?: boolean;
  /** What the text is compared as. Default: trimmed, whitespace collapsed. */
  normalizer?: (text: string) => string;
}

/** What every query takes. */
export interface QueryOptions extends TextMatchOptions {
  /**
   * Also match views hidden by themselves or an ancestor (`display: "none"`, `aria-hidden`,
   * `accessibilityElementsHidden`, `importantForAccessibility: "no-hide-descendants"`): a
   * `List`'s recycled rows, for one. Default false, as RN Testing Library's.
   */
  includeHiddenElements?: boolean;
}

/** What `getByRole` and its kin match besides the role, as RN Testing Library's do. */
export interface RoleOptions extends QueryOptions {
  /** The accessible name: its label (`accessibilityLabel`, `aria-label`, `aria-labelledby`), else its text. */
  name?: TextMatch;
  /** `accessibilityState` (or `aria-*`): `disabled`, `selected` and `busy` are false when unset. */
  disabled?: boolean;
  selected?: boolean;
  busy?: boolean;
  /** Matches only a view that sets it: one that doesn't isn't checkable or expandable. */
  checked?: boolean | "mixed";
  expanded?: boolean;
  /** `accessibilityValue` (or `aria-value*`): the keys given must match. */
  value?: { min?: number; max?: number; now?: number; text?: TextMatch };
}

/** Host views a screen reader reads without `accessible` (RN Testing Library's list). */
const ACCESSIBLE_BY_DEFAULT = new Set(["RCTText", "AndroidTextInput", "AndroidSwitch", "Switch"]);

function isAccessibilityElement(node: FakeNode): boolean {
  if (node.props.accessible !== undefined) return node.props.accessible === true;
  return ACCESSIBLE_BY_DEFAULT.has(node.viewName);
}

/** The views hidden by themselves or an ancestor (`display: "none"`, `aria-hidden`, ...): one walk of the screen. */
function hiddenTags(): Set<number> {
  const hidden = new Set<number>();
  walk(current().fabric.root(ROOT), (node, parent) => {
    const p = node.props;
    if (
      (parent && hidden.has(parent.tag)) ||
      offScreen(node, parent) ||
      p.display === "none" ||
      p.importantForAccessibility === "no-hide-descendants" ||
      p.accessibilityElementsHidden === true
    ) {
      hidden.add(node.tag);
    }
  });
  // An open Modal is a window over the app's: TalkBack reads only it, the last one shown.
  const inside = topModal();
  if (inside) walk(current().fabric.root(ROOT), (node) => void (inside.has(node.tag) || hidden.add(node.tag)));
  return hidden;
}

/** The views in the Modal shown last (it and what's in it), or null with none open. */
function topModal(): Set<number> | null {
  let top: FakeNode | undefined;
  walk(current().fabric.root(ROOT), (node) => void (node.viewName === "RCTModalHostView" && (top = node)));
  if (!top) return null;
  const inside = new Set([top.tag]);
  walk(top.children, (node) => void inside.add(node.tag));
  return inside;
}

/** Screens see-through modals leave visible under them. */
const SEE_THROUGH = new Set(["transparentModal", "containedTransparentModal"]);

/**
 * A navigator's screen the user can't see: in a native stack, one covered by a later screen
 * (react-native-screens detaches it from the window, so TalkBack doesn't read it either); in
 * native tabs, one not selected.
 */
function offScreen(node: FakeNode, parent: FakeNode | undefined): boolean {
  if (!parent) return false;
  if (parent.viewName === "RNSScreenStack" && node.viewName === "RNSScreen") {
    const above = parent.children.slice(parent.children.indexOf(node) + 1);
    return above.some((screen) => !SEE_THROUGH.has(screen.props.stackPresentation as string));
  }
  if (parent.viewName === "RNSTabsHostAndroid" && node.viewName === "RNSTabsScreenAndroid") {
    const selected = selectedTab(parent);
    return selected !== undefined && node.props.screenKey !== selected;
  }
  return false;
}

/** What each native tabs host shows, by tag: the tab JS last asked for, or the one a test tapped since. */
const tabHosts = new Map<number, { request: unknown; selected: string | undefined; provenance: number }>();

function tabHost(host: FakeNode) {
  const request = host.props.navStateRequest as { selectedScreenKey?: string } | undefined;
  let state = tabHosts.get(host.tag);
  if (!state || state.request !== request) {
    state = { request, selected: request?.selectedScreenKey, provenance: state?.provenance ?? 0 };
    tabHosts.set(host.tag, state);
  }
  return state;
}

const selectedTab = (host: FakeNode): string | undefined => tabHost(host).selected;

/** The accessible name: the label, else the views it's labelled by, else its text. */
function nameOf(node: FakeNode): string {
  if (typeof node.props.accessibilityLabel === "string") return node.props.accessibilityLabel;
  const by = node.props.accessibilityLabelledBy;
  if (by != null) {
    const ids = (Array.isArray(by) ? by : String(by).split(",")).map((id) => String(id).trim());
    const labels = current().all().filter((n) => ids.includes(n.props.nativeID as string));
    if (labels.length) return labels.map(textOf).join(" ");
  }
  return textOf(node);
}

function matchesState(node: FakeNode, options: RoleOptions): boolean {
  const state = (node.props.accessibilityState ?? {}) as Record<string, unknown>;
  for (const key of ["disabled", "selected", "busy"] as const) {
    if (options[key] !== undefined && options[key] !== (state[key] ?? false)) return false;
  }
  for (const key of ["checked", "expanded"] as const) {
    if (options[key] !== undefined && options[key] !== state[key]) return false;
  }
  if (options.value) {
    const value = (node.props.accessibilityValue ?? {}) as Record<string, unknown>;
    for (const [key, expected] of Object.entries(options.value)) {
      if (expected === undefined) continue;
      if (key === "text" ? !matches(value.text, expected as TextMatch) : value[key] !== expected) return false;
    }
  }
  return true;
}

/** Accessibility elements with this role (`role`, else `accessibilityRole`), as RN Testing Library matches them. */
const byRole = (role: TextMatch, options: RoleOptions = {}): Finder => (nodes) =>
  nodes.filter(
    (n) =>
      matches(n.props.role ?? n.props.accessibilityRole, role) &&
      isAccessibilityElement(n) &&
      (options.name === undefined || matches(nameOf(n), options.name)) &&
      matchesState(n, options),
  );

function describeQuery(kind: string, match: TextMatch, options?: RoleOptions): string {
  const text = (m: TextMatch) => (typeof m === "string" ? JSON.stringify(m) : String(m));
  let described = `${kind} ${text(match)}`;
  if (options?.name !== undefined) described += ` named ${text(options.name)}`;
  const { name: _name, includeHiddenElements: _hidden, ...state } = options ?? {};
  if (Object.keys(state).length) described += ` with ${JSON.stringify(state)}`;
  return described;
}

/**
 * Queries leave out hidden views (`display: "none"` and the like, `QueryOptions`) unless asked:
 * a `List` keeps recycled rows mounted and hidden, still bound to items, with their testIDs.
 * Each kind has RN Testing Library's six: `getBy` (throws on none or several), `getAllBy` (on
 * none), `queryBy` (null on none), `queryAllBy`, `findBy` and `findAllBy` (wait for them).
 */
export interface Queries {
  /** By `testID`. */
  getByTestId(id: TextMatch, options?: QueryOptions): TestElement;
  getAllByTestId(id: TextMatch, options?: QueryOptions): TestElement[];
  queryByTestId(id: TextMatch, options?: QueryOptions): TestElement | null;
  queryAllByTestId(id: TextMatch, options?: QueryOptions): TestElement[];
  findByTestId(id: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement>;
  findAllByTestId(id: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement[]>;
  /** Texts (and inputs) whose whole text matches, nested texts included. */
  getByText(text: TextMatch, options?: QueryOptions): TestElement;
  getAllByText(text: TextMatch, options?: QueryOptions): TestElement[];
  queryByText(text: TextMatch, options?: QueryOptions): TestElement | null;
  queryAllByText(text: TextMatch, options?: QueryOptions): TestElement[];
  findByText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement>;
  findAllByText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement[]>;
  /** Inputs by `placeholder`. */
  getByPlaceholderText(text: TextMatch, options?: QueryOptions): TestElement;
  getAllByPlaceholderText(text: TextMatch, options?: QueryOptions): TestElement[];
  queryByPlaceholderText(text: TextMatch, options?: QueryOptions): TestElement | null;
  queryAllByPlaceholderText(text: TextMatch, options?: QueryOptions): TestElement[];
  findByPlaceholderText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement>;
  findAllByPlaceholderText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement[]>;
  /** Inputs by the text in them (typed, or written by the app). */
  getByDisplayValue(value: TextMatch, options?: QueryOptions): TestElement;
  getAllByDisplayValue(value: TextMatch, options?: QueryOptions): TestElement[];
  queryByDisplayValue(value: TextMatch, options?: QueryOptions): TestElement | null;
  queryAllByDisplayValue(value: TextMatch, options?: QueryOptions): TestElement[];
  findByDisplayValue(value: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement>;
  findAllByDisplayValue(value: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement[]>;
  /** By `accessibilityLabel` (or `aria-label`). */
  getByLabelText(text: TextMatch, options?: QueryOptions): TestElement;
  getAllByLabelText(text: TextMatch, options?: QueryOptions): TestElement[];
  queryByLabelText(text: TextMatch, options?: QueryOptions): TestElement | null;
  queryAllByLabelText(text: TextMatch, options?: QueryOptions): TestElement[];
  findByLabelText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement>;
  findAllByLabelText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement[]>;
  /** By `accessibilityHint`. */
  getByHintText(text: TextMatch, options?: QueryOptions): TestElement;
  getAllByHintText(text: TextMatch, options?: QueryOptions): TestElement[];
  queryByHintText(text: TextMatch, options?: QueryOptions): TestElement | null;
  queryAllByHintText(text: TextMatch, options?: QueryOptions): TestElement[];
  findByHintText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement>;
  findAllByHintText(text: TextMatch, options?: QueryOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement[]>;
  /** By role (`role` or `accessibilityRole`), among the views a screen reader reads: `accessible`
   * ones (a Pressable, a Button), texts, inputs and switches. `name` matches the label, else the
   * text inside: `getByRole("button", { name: "Save" })`. */
  getByRole(role: TextMatch, options?: RoleOptions): TestElement;
  getAllByRole(role: TextMatch, options?: RoleOptions): TestElement[];
  queryByRole(role: TextMatch, options?: RoleOptions): TestElement | null;
  queryAllByRole(role: TextMatch, options?: RoleOptions): TestElement[];
  findByRole(role: TextMatch, options?: RoleOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement>;
  findAllByRole(role: TextMatch, options?: RoleOptions & WaitForOptions, waitForOptions?: WaitForOptions): Promise<TestElement[]>;
}

function bind(nodes: () => FakeNode[]): Queries {
  const all = (find: Finder, options?: QueryOptions) => {
    let candidates = nodes();
    if (!options?.includeHiddenElements) {
      const hidden = hiddenTags();
      candidates = candidates.filter((n) => !hidden.has(n.tag));
    }
    const outer = matchOptions;
    matchOptions = { exact: options?.exact, normalizer: options?.normalizer ?? normalize };
    try {
      return find(candidates).map((n) => new TestElement(n.tag));
    } finally {
      matchOptions = outer;
    }
  };
  const query = (kind: string, find: Finder, match: TextMatch, options?: RoleOptions) => {
    const found = all(find, options);
    if (found.length > 1) throw new Error(`Found ${found.length} views by ${describeQuery(kind, match, options)}; use getAllBy… for several.`);
    return found[0] ?? null;
  };
  const get = (kind: string, find: Finder, match: TextMatch, options?: RoleOptions) => {
    const found = query(kind, find, match, options);
    if (!found) throw new Error(`No view found by ${describeQuery(kind, match, options)}.${hiddenNote(find, options)}${nativeTextNote(kind, match)}${roleNote(kind, match, options)}\n\n${formatTree(rootJSON())}`);
    return found;
  };
  const getAll = (kind: string, find: Finder, match: TextMatch, options?: RoleOptions) => {
    const found = all(find, options);
    if (found.length === 0) throw new Error(`No view found by ${describeQuery(kind, match, options)}.${hiddenNote(find, options)}${nativeTextNote(kind, match)}${roleNote(kind, match, options)}`);
    return found;
  };
  /** When a query found nothing visible: how many hidden views it would have matched. */
  // A role query by name that found nothing, where that text is on the screen: what it lacks is
  // the role (a Pressable has none unless given one), which screen readers need too.
  const roleNote = (kind: string, match: TextMatch, options?: RoleOptions) => {
    if (kind !== "role" || options?.name === undefined || all(byText(options.name)).length === 0) return "";
    return ` Text matching ${typeof options.name === "string" ? JSON.stringify(options.name) : String(options.name)} is on the screen, in no view with role ${JSON.stringify(match)}: give its Pressable role="${String(match)}" (screen readers announce it by its role too).`;
  };
  const hiddenNote = (find: Finder, options?: QueryOptions) => {
    if (options?.includeHiddenElements) return "";
    const hidden = all(find, { includeHiddenElements: true }).length;
    return hidden ? ` ${hidden} hidden view${hidden > 1 ? "s" : ""} match (display: "none", behind an open Modal, or the like); pass { includeHiddenElements: true } to include them.` : "";
  };
  const kinds = {
    TestId: ["testID", (m) => byTestId(m)],
    Text: ["text", (m) => byText(m)],
    PlaceholderText: ["placeholder", (m) => byPlaceholder(m)],
    DisplayValue: ["display value", (m) => byDisplayValue(m)],
    LabelText: ["label", (m) => byLabel(m)],
    HintText: ["hint", (m) => byHint(m)],
    Role: ["role", (m, options) => byRole(m, options)],
  } satisfies Record<string, [string, (match: TextMatch, options?: RoleOptions) => Finder]>;
  const queries: Record<string, unknown> = {};
  for (const [name, [label, finder]] of Object.entries(kinds)) {
    queries[`getBy${name}`] = (m: TextMatch, options?: RoleOptions) => get(label, finder(m, options), m, options);
    queries[`getAllBy${name}`] = (m: TextMatch, options?: RoleOptions) => getAll(label, finder(m, options), m, options);
    queries[`queryBy${name}`] = (m: TextMatch, options?: RoleOptions) => query(label, finder(m, options), m, options);
    queries[`queryAllBy${name}`] = (m: TextMatch, options?: RoleOptions) => all(finder(m, options), options);
    // The wait's options in the second argument, or in a third as RN Testing Library's.
    queries[`findBy${name}`] = (m: TextMatch, { timeout, interval, ...options }: RoleOptions & WaitForOptions = {}, wait: WaitForOptions = {}) =>
      waitFor(() => get(label, finder(m, options), m, options), { timeout: wait.timeout ?? timeout, interval: wait.interval ?? interval });
    queries[`findAllBy${name}`] = (m: TextMatch, { timeout, interval, ...options }: RoleOptions & WaitForOptions = {}, wait: WaitForOptions = {}) =>
      waitFor(() => getAll(label, finder(m, options), m, options), { timeout: wait.timeout ?? timeout, interval: wait.interval ?? interval });
  }
  return queries as unknown as Queries;
}


/**
 * The queries, over `element` and the views inside it, as RN Testing Library's: a row of a list,
 * a dialog. `within(screen.getByTestId("row-2")).getByRole("button", { name: "Delete" })`.
 */
export function within(element: TestElement): Queries {
  return bind(() => {
    const node = current().find(element.tag);
    if (!node) throw new Error(`within: the view (tag ${element.tag}) is no longer on the screen.`);
    const out: FakeNode[] = [node];
    walk(node.children, (child) => void out.push(child));
    return out;
  });
}

/** The queries, over what the last `render` rendered. */
export const screen: Queries & { toJSON(): JSONNode[]; debug(): void } = {
  ...bind(() => current().all()),
  toJSON: () => rootJSON(),
  debug: () => console.log(formatTree(rootJSON())),
};

// --- Waiting ----------------------------------------------------------------------------------

export interface WaitForOptions {
  /** How long to keep trying, in ms. Default 1000. */
  timeout?: number;
  /** How long between tries, in ms. Default 50. */
  interval?: number;
}

interface FakeClock {
  isFakeTimers(): boolean;
  advanceTimersByTimeAsync(ms: number): Promise<unknown>;
}

/** Vitest's `vi`, when tests use fake timers: waiting advances them instead of sleeping. */
function fakeClock(): FakeClock | null {
  const vi = (globalThis as { __solidNativeVi?: FakeClock }).__solidNativeVi;
  return vi?.isFakeTimers() ? vi : null;
}

/**
 * Calls `check` until it stops throwing, and returns what it returned: for what shows up after
 * a promise or a timer. With fake timers, it advances them instead of waiting.
 */
export async function waitFor<T>(check: () => T, { timeout = 1000, interval = 50 }: WaitForOptions = {}): Promise<T> {
  let waited = 0;
  for (;;) {
    try {
      settle();
      return check();
    } catch (error) {
      if (waited >= timeout) throw error;
    }
    const clock = fakeClock();
    if (clock) await clock.advanceTimersByTimeAsync(interval);
    else await new Promise((resolve) => setTimeout(resolve, interval));
    // The UI thread's time passes too: animations and exits run their frames, as on device.
    if (rendered) uiThread?.advance(interval);
    waited += interval;
  }
}

// --- Events -----------------------------------------------------------------------------------

/** A one-finger touch event's payload on the view `tag`, down (`touches` has it) or lifted. */
function touchPayload(tag: number, down: boolean): Record<string, unknown> {
  const touch = { identifier: 0, target: tag, pageX: 0, pageY: 0, locationX: 0, locationY: 0, timestamp: Date.now() };
  return { ...touch, touches: down ? [touch] : [], changedTouches: [touch] };
}

/**
 * For a text query that found nothing: the text a native bar draws itself (a tab item's title, a
 * stack header's title), which isn't a view, and how a test gets at it.
 */
function nativeTextNote(kind: string, match: unknown): string {
  if (kind !== "text" || !(typeof match === "string" || match instanceof RegExp)) return "";
  const nodes = current().all();
  const tab = nodes.find((n) => n.viewName === "RNSTabsScreenAndroid" && matches(n.props.title, match as TextMatch));
  if (tab) return ` "${String(tab.props.title)}" is a tab item's title, which the native tab bar draws (not a view): native.pressTab("${String(tab.props.title)}") selects it.`;
  const header = nodes.find((n) => n.viewName === "RNSScreenStackHeaderConfig" && matches(n.props.title, match as TextMatch));
  if (header) return ` "${String(header.props.title)}" is a stack header's title, which the native header draws (not a view): it's the header config's title prop.`;
  return "";
}

/**
 * Whether a touch can reach the view `tag`: no `pointerEvents: "none"` on it or around it, no
 * `"box-only"` around it, and not behind an open Modal (its window takes the touches).
 */
function touchable(tag: number): boolean {
  const modal = topModal();
  if (modal && !modal.has(tag)) return false;
  for (let node = current().find(tag), self = true; node; node = current().parentOf(node.tag), self = false) {
    const mode = node.props.pointerEvents; // the prop and `style.pointerEvents` both arrive as this
    if (mode === "none" || (!self && mode === "box-only")) return false;
  }
  return true;
}

/** The element, or the nearest one around it, that a gesture is attached to (a Pressable's view). */
function pressable(element: TestElement): number[] {
  const { gestures } = current();
  for (let at: TestElement | null = element; at; at = at.parent) {
    try {
      return [at.tag, ...gestures.tagsOn(current().find(at.tag)!)];
    } catch {
      // No gesture on this one: try its parent.
    }
  }
  throw new Error(`fireEvent.press: nothing pressable at or around this ${componentName(element.type)} (tag ${element.tag}): no Pressable, Button or Text with onPress.\n\n${formatTree([element.toJSON()])}`);
}

const INSIDE = { x: 1, y: 1, absoluteX: 1, absoluteY: 1 };

/** Whether the UI thread listens for `type` on `tag` (a TextInput's controller, `on<Event>UI`). */
function listensOnUI(tag: number, type: string): boolean {
  const log = uiLayer?.listening ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    const [op, at, what] = log[i]!;
    if (at === tag && what === type) return op === "listen";
  }
  return false;
}

/**
 * As RN Testing Library: a direct event on a view without its handler goes to the nearest view
 * around it with one (`fireEvent(scrollView, "refresh")` reaches the RefreshControl around it;
 * `fireEvent(text, "layout")` stays on the text, which has no one to pass it to).
 */
function handlerTarget(element: TestElement, type: string): TestElement {
  const name = directHandlerName(type);
  if (!name) return element;
  const handles = (at: TestElement) => {
    const node = current().find(at.tag);
    return !!node && (name in (node.instanceHandle as HostNode).handlers || listensOnUI(at.tag, type));
  };
  if (handles(element)) return element;
  for (let at = element.parent; at; at = at.parent) if (handles(at)) return at;
  return element;
}

function dispatch(element: TestElement, type: string, payload: Record<string, unknown>): void {
  const { fabric } = current();
  element = handlerTarget(element, type);
  const node = current().find(element.tag);
  if (!node) throw new Error(`fireEvent: the view (tag ${element.tag}) is no longer on the screen.`);
  fabric.runTask(() => {
    // As native does: the UI thread's handlers (a TextInput's controller, `on<Event>UI`) first.
    uiLayer?.emit(node.tag, type, payload);
    flushUI();
    fabric.dispatchEvent(node, type, payload);
    flush();
  });
  if (node.viewName === "AndroidTextInput" && type === "topFocus") focusedInput = node.tag;
  if (node.viewName === "AndroidTextInput" && type === "topBlur" && focusedInput === node.tag) focusedInput = null;
}

/**
 * Moves a press's handler on, as native would: a handler whose view went (an `onPress` that
 * unmounted its own Pressable: Dismiss, Clear, Close) gets nothing more.
 */
/** The handler of this kind (`PanGestureHandler`) on the element or the nearest view around it. */
function gestureAround(element: TestElement, name: string, what: string): number {
  const { gestures } = current();
  for (let at: TestElement | null = element; at; at = at.parent) {
    let tags: number[] = [];
    try {
      tags = gestures.tagsOn(current().find(at.tag)!);
    } catch {
      // No gesture on this one: try its parent.
    }
    const found = tags.find((tag) => gestures.isLive(tag) && gestures.handler(tag).name === name);
    if (found !== undefined) return found;
  }
  throw new Error(`fireEvent.${what}: no ${name} at or around this ${componentName(element.type)} (tag ${element.tag}).`);
}

function step(handler: number, state: State): void {
  const { gestures } = current();
  if (gestures.isLive(handler)) gestures.setState(handler, state, INSIDE);
}

let eventCount = 0;
/** RN's Pressability: a press out waits until the press has lasted this long. */
const MIN_PRESS_DURATION = 130;

/**
 * Sends `element` a native event: `fireEvent(input, "submitEditing", { text })` sends
 * `topSubmitEditing`, which reaches `onSubmitEditing`. The helpers below cover the usual ones.
 */
export const fireEvent = Object.assign(
  (element: TestElement, event: string, payload: unknown = {}): void | Promise<void> => {
    const raw = event.replace(/^on/, "").replace(/^top/, "");
    const name = raw[0]!.toLowerCase() + raw.slice(1);
    // RN Testing Library's names, for what goes through native here (a gesture, the input's
    // text): the helper does it as the device would, where a bare event would do nothing.
    if (name === "press") return fireEvent.press(element);
    if (name === "longPress") return fireEvent.longPress(element);
    if (name === "pressIn") return fireEvent.pressIn(element);
    if (name === "pressOut") return fireEvent.pressOut(element);
    if (name === "changeText" && typeof payload === "string") return fireEvent.changeText(element, payload);
    if (name === "valueChange" && element.type === "AndroidSwitch") {
      if (payload !== (element.props.on === true)) fireEvent.press(element);
      return;
    }
    // RN Testing Library's handler argument, `{ nativeEvent: … }`: native sends what's inside.
    const body = payload !== null && typeof payload === "object" && "nativeEvent" in payload ? (payload as { nativeEvent: unknown }).nativeEvent : payload;
    dispatch(element, `top${raw[0]!.toUpperCase()}${raw.slice(1)}`, body as Record<string, unknown>);
  },
  {
    /**
     * A tap: the finger goes down and lifts on the element, or on the pressable around it (a
     * Text in a Pressable). `onPressIn`, `onPress`, then `onPressOut` once its minimum
     * duration has passed.
     */
    press(element: TestElement): void {
      // A Switch toggles itself on device (Android's SwitchCompat): it sends its new value.
      if (element.type === "AndroidSwitch") {
        if (element.props.enabled !== false) dispatch(element, "topChange", { value: element.props.on !== true });
        return;
      }
      // A text input takes the tap itself: it gets focus (an editable one), as on device.
      if (element.type === "AndroidTextInput") {
        if (element.props.editable !== false && focusedInput !== element.tag && touchable(element.tag)) {
          dispatch(element, "topFocus", { text: element.text });
        }
        return;
      }
      const { fabric } = current();
      const [viewTag, handler] = pressable(element);
      // As native's hit test (and RN Testing Library): a touch doesn't reach a view under
      // `pointerEvents: "none"`, or inside a `"box-only"` one.
      if (!touchable(viewTag!)) return;
      // The finger's touch events too, around the gesture's, as a view's touches bubble on
      // device: a scroll view hears its taps by them (keyboardShouldPersistTaps).
      const target = new TestElement(viewTag!);
      dispatch(target, "topTouchStart", touchPayload(viewTag!, true));
      fabric.runTask(() => {
        try {
          step(handler!, State.BEGAN);
          step(handler!, State.ACTIVE);
          step(handler!, State.END);
        } finally {
          flush();
        }
      });
      if (current().find(viewTag!)) dispatch(target, "topTouchEnd", touchPayload(viewTag!, false));
    },
    /**
     * A drag by `{ x, y }` dp on the element's pan gesture (or the nearest one around it): down,
     * active, `steps` moves, then up with `velocity` (dp/s; default: the distance over 100 ms,
     * a quick swipe). `onBegin`, `onActivate`, `onUpdate`, then `onDeactivate` and `onFinalize`,
     * through the gesture handler as on device.
     */
    pan(element: TestElement, by: { x?: number; y?: number }, { steps = 5, velocity }: { steps?: number; velocity?: { x?: number; y?: number } } = {}): void {
      const { fabric, gestures } = current();
      const tag = gestureAround(element, "PanGestureHandler", "pan");
      const dx = by.x ?? 0;
      const dy = by.y ?? 0;
      const vx = velocity?.x ?? dx * 10;
      const vy = velocity?.y ?? dy * 10;
      const at = (t: number) => {
        const x = INSIDE.x + dx * t;
        const y = INSIDE.y + dy * t;
        return { x, y, absoluteX: x, absoluteY: y, translationX: dx * t, translationY: dy * t, velocityX: t === 0 ? 0 : vx, velocityY: t === 0 ? 0 : vy, numberOfPointers: 1 };
      };
      fabric.runTask(() => {
        try {
          if (!gestures.isLive(tag)) return;
          gestures.setState(tag, State.BEGAN, at(0));
          gestures.setState(tag, State.ACTIVE, at(0));
          for (let i = 1; i <= steps && gestures.isLive(tag); i++) gestures.update(tag, at(i / steps));
          if (gestures.isLive(tag)) gestures.setState(tag, State.END, at(1));
        } finally {
          flush();
        }
      });
    },
    /**
     * A finger down on the element and held there: `onPressIn`, and a Pressable's `pressed`
     * state, until `pressOut`.
     */
    pressIn(element: TestElement): void {
      const { fabric } = current();
      const [viewTag, handler] = pressable(element);
      if (!touchable(viewTag!)) return;
      fabric.runTask(() => {
        try {
          step(handler!, State.BEGAN);
        } finally {
          flush();
        }
      });
    },
    /**
     * After `pressIn`, the finger leaving without a press (it slid off, a scroll took the touch):
     * `onPressOut`, and no `onPress`. It comes once the press has lasted RN's minimum (130 ms),
     * as on device, which this waits for.
     */
    async pressOut(element: TestElement): Promise<void> {
      const { fabric } = current();
      const [, handler] = pressable(element);
      fabric.runTask(() => {
        try {
          step(handler!, State.CANCELLED);
        } finally {
          flush();
        }
      });
      const clock = fakeClock();
      if (clock) await clock.advanceTimersByTimeAsync(MIN_PRESS_DURATION);
      else await new Promise((resolve) => setTimeout(resolve, MIN_PRESS_DURATION));
      flush();
    },
    /** A long press: down, held past `delayLongPress`, then up. Needs fake timers to wait. */
    async longPress(element: TestElement, ms = 600): Promise<void> {
      const { fabric } = current();
      const [, handler] = pressable(element);
      fabric.runTask(() => {
        try {
          step(handler!, State.BEGAN);
        } finally {
          flush();
        }
      });
      const clock = fakeClock();
      if (clock) await clock.advanceTimersByTimeAsync(ms);
      else await new Promise((resolve) => setTimeout(resolve, ms));
      fabric.runTask(() => {
        try {
          step(handler!, State.ACTIVE);
          step(handler!, State.END);
        } finally {
          flush();
        }
      });
    },
    /** Typing in a TextInput: native reports its whole new text (`onChangeText`, `onChange`). */
    changeText(element: TestElement, text: string): void {
      // A read-only input takes no typing, as on device (and as RN Testing Library skips it).
      if (element.props.editable === false) return;
      // Native shows what's typed, then tells JS (whose controller may write over it).
      syncInputTexts();
      // `maxLength` is Android's length filter: it keeps what fits, and a key past the limit
      // changes nothing, so no change is sent.
      const limit = element.props.maxLength;
      if (typeof limit === "number" && text.length > limit) {
        text = text.slice(0, limit);
        if (text === inputText(current().find(element.tag)!)) return;
      }
      inputTexts.set(element.tag, text);
      dispatch(element, "topChange", { text, eventCount: ++eventCount, selection: { start: text.length, end: text.length } });
    },
    /**
     * Typing `text` key by key, at the end of what's in the input, as RN Testing Library's
     * `userEvent.type`: focus, then for each key `onKeyPress` and a change, each one going
     * through the input's controller (a mask formats as the user types), then `onEndEditing`
     * and blur unless `skipBlur`. `"\b"` is Backspace. `submitEditing` presses the submit key
     * after the text (`onSubmitEditing`), before the blur.
     */
    type(element: TestElement, text: string, options: TypeOptions = {}): void {
      if (element.props.editable === false) return;
      dispatch(element, "topFocus", { text: element.text });
      for (const key of text) {
        const now = element.text;
        dispatch(element, "topKeyPress", { key: key === "\b" ? "Backspace" : key === "\n" ? "Enter" : key });
        if (key === "\n") {
          // As Android's ReactEditText: by submitBehavior, else single-line submits and blurs.
          const multiline = element.props.multiline === true;
          const behavior = element.props.submitBehavior as string | undefined;
          const submit = behavior === undefined ? !multiline : behavior === "submit" || behavior === "blurAndSubmit";
          const blur = behavior === undefined ? !multiline : behavior === "blurAndSubmit";
          if (submit) dispatch(element, "topSubmitEditing", { text: now });
          if (blur) {
            // Focus has left: the rest of the keys don't reach it.
            dispatch(element, "topEndEditing", { text: now });
            dispatch(element, "topBlur", { text: now });
            if (keyboardShown) moveKeyboard(0);
            return;
          }
          if (submit || !multiline) continue;
        }
        fireEvent.changeText(element, key === "\b" ? now.slice(0, -1) : now + key);
      }
      if (options.submitEditing) dispatch(element, "topSubmitEditing", { text: element.text });
      if (options.skipBlur) return;
      dispatch(element, "topEndEditing", { text: element.text });
      dispatch(element, "topBlur", { text: element.text });
    },
    /** Selecting all and deleting it: one change to `""`. */
    clear(element: TestElement): void {
      fireEvent.changeText(element, "");
    },
    /** The keyboard's submit key in a TextInput (`onSubmitEditing`). */
    submitEditing(element: TestElement): void {
      dispatch(element, "topSubmitEditing", { text: element.text });
    },
    /** A scroll to `y` (or `{ x, y }`) in a ScrollView or a list (`onScroll`). */
    scroll(element: TestElement, offset: number | { x?: number; y?: number }, size: { content?: { width: number; height: number }; layout?: { width: number; height: number } } = {}): void {
      const { x = 0, y = 0 } = typeof offset === "number" ? { y: offset } : offset;
      dispatch(element, "topScroll", {
        contentOffset: { x, y },
        contentSize: size.content ?? { width: 0, height: 0 },
        layoutMeasurement: size.layout ?? { width: 0, height: 0 },
        contentInset: { top: 0, left: 0, bottom: 0, right: 0 },
        zoomScale: 1,
      });
    },
    /** A new layout for the element (`onLayout`, and what `measure` returns). */
    layout(element: TestElement, layout: { x?: number; y?: number; width: number; height: number }): void {
      const { fabric } = current();
      const full = { x: 0, y: 0, ...layout };
      fabric.setLayout(current().find(element.tag)!, { ...full, pageX: full.x, pageY: full.y });
      // The test gives sizes now: check touch targets against them.
      muteDevWarnings([]);
      dispatch(element, "topLayout", { layout: full });
    },
  },
);

/**
 * RN Testing Library's `renderHook`: runs `primitive` inside a rendered component, so it has
 * what the app's tree gives (its owner, `wrapper`'s contexts), and returns what it returned. A
 * Solid primitive runs once: `result.current` is its return value, accessors and all, read
 * after `act`. `createTodos(storage)` needs none of this: `createRoot` (above) does.
 */
export function renderHook<T>(primitive: () => T, options: Pick<RenderOptions, "wrapper"> = {}): { result: { readonly current: T }; unmount(): void } {
  let value: { current: T } | undefined;
  const { unmount } = render(() => {
    value = { current: primitive() };
    return null as unknown as JSX.Element;
  }, options);
  if (!value) throw new Error("renderHook: the primitive didn't run.");
  return { result: value, unmount };
}

/** The window's safe-area insets in this test (`native.setSafeAreaInsets`): zero until set. */
const safeArea = { insets: { top: 0, right: 0, bottom: 0, left: 0 }, changed: false };
const safeAreaMetrics = () => ({ insets: { ...safeArea.insets }, frame: { x: 0, y: 0, ...stubs.Dimensions.get("window") } });

/** How `type` types, as RN Testing Library's `userEvent.type`. */
export interface TypeOptions {
  /** Keep focus after typing: no `onEndEditing`, no blur. */
  skipBlur?: boolean;
  /** Press the submit key after typing (`onSubmitEditing`), before the blur. */
  submitEditing?: boolean;
}

/** What RN Testing Library's `userEvent` methods do, here. */
export interface UserEvent {
  press(element: TestElement): Promise<void>;
  longPress(element: TestElement, options?: { duration?: number }): Promise<void>;
  type(element: TestElement, text: string, options?: TypeOptions): Promise<void>;
  clear(element: TestElement): Promise<void>;
  /** Pastes `text` at the end of the input: one change, as a paste is. */
  paste(element: TestElement, text: string): Promise<void>;
  scrollTo(element: TestElement, options: { y?: number; x?: number }): Promise<void>;
}

/**
 * RN Testing Library's `userEvent`, for tests written against it: `const user =
 * userEvent.setup(); await user.press(button)`. The same as `fireEvent`'s helpers, which are
 * synchronous here (a press is down and up at once, `type` is a key at a time).
 */
export const userEvent: UserEvent & { setup(options?: unknown): UserEvent } = {
  setup: () => userEvent,
  press: async (element) => fireEvent.press(element),
  longPress: (element, options = {}) => fireEvent.longPress(element, options.duration),
  type: async (element, text, options) => fireEvent.type(element, text, options),
  clear: async (element) => fireEvent.clear(element),
  paste: async (element, text) => fireEvent.changeText(element, element.text + text),
  scrollTo: async (element, { x = 0, y = 0 }) => fireEvent.scroll(element, { x, y }),
};

export type { JSONNode, TestUIThread };
export type { ComponentState, StateEntry, StateTarget } from "@vipierozan99/solid-native-renderer/state-access";

// --- React Native's imperative APIs -------------------------------------------------------------

let keyboardShown = false;
/** The TextInput with focus, as native has it: what its `blur` command blurs. */
let focusedInput: number | null = null;

/** What UI handlers just set reaches native now, not a microtask later: as one frame on device. */
function flushUI(): void {
  uiThread?.graph.flush();
}

function moveKeyboard(height: number): void {
  const window = stubs.Dimensions.get("window");
  fromNative(() => {
    keyboardShown = height > 0;
    if (height > 0) stubs.DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { screenX: 0, screenY: window.height - height, width: window.width, height } });
    else stubs.DeviceEventEmitter.emit("keyboardDidHide", null);
    // Animated's keyboard values: react-native-keyboard-controller's frames, on the UI thread.
    for (const provider of rendered?.all().filter((node) => node.viewName === "KeyboardControllerView") ?? []) {
      const frame = { height, progress: height > 0 ? 1 : 0, duration: 250, target: -1 };
      for (const type of ["topKeyboardMoveStart", "topKeyboardMove", "topKeyboardMoveEnd"]) {
        uiLayer?.emit(provider.tag, type, frame);
        rendered!.fabric.dispatchEvent(provider, type, frame);
      }
    }
    flushUI();
  });
}

/** Runs what native would send (a back press, an app-state change), committing it when something is rendered. */
function fromNative<T>(work: () => T): T {
  return act(work);
}

/**
 * The fakes of RN's imperative APIs (core's `Alert`, `Linking`, `AppState`, …): what the app
 * asked of them, and what native would send. Put back as a fresh app has them after each test.
 */
export const native = {
  /** Alerts shown and not yet answered, oldest first: `{ title, message, buttons }`. */
  alerts: stubs.alerts,
  /** Presses the button labelled `text` in the latest alert ("OK" when it gave none). */
  pressAlertButton: (text: string): void => fromNative(() => stubs.pressAlertButton(text)),
  /** Dismisses the latest alert by tapping outside it. */
  dismissAlert: (): void => fromNative(() => stubs.dismissAlert()),
  /** URLs `Linking.openURL` opened. */
  openedURLs: stubs.openedURLs,
  /** Another app opens `url` in this one: `Linking`'s `url` event. */
  openURL: (url: string): void => fromNative(() => stubs.openURLFromOutside(url)),
  /** `initialURL` (what `getInitialURL` gives), `canOpen(url)` (what `canOpenURL` answers; false makes `openURL` reject). */
  linking: stubs.linking,
  /** Android's system Back: the top open `Modal`'s `onRequestClose`, else the latest `BackHandler` listener first. Returns whether one handled it. */
  pressBack: (): boolean => {
    // An open Modal's window takes Back first on Android: its `onRequestClose`, whether or not it has one.
    const modal = rendered?.all().filter((node) => node.viewName === "RCTModalHostView").at(-1);
    if (modal) {
      const { fabric } = current();
      fabric.runTask(() => {
        fabric.dispatchEvent(modal, "topRequestClose", {});
        flush();
      });
      return true;
    }
    return fromNative(() => stubs.BackHandler.press());
  },
  /**
   * A tap on a native bottom tab's item (`Tabs`), found by its `tabBarItemTestID` or `title`: the
   * bar is drawn by native, so it isn't on the screen queries search.
   */
  pressTab: (item: string): void => {
    const { fabric } = current();
    const items = current()
      .all()
      .filter((n) => n.viewName === "RNSTabsScreenAndroid" && (n.props.tabBarItemTestID === item || n.props.title === item));
    if (items.length !== 1) {
      const all = current().all().filter((n) => n.viewName === "RNSTabsScreenAndroid").map((n) => `"${n.props.tabBarItemTestID ?? n.props.title}"`);
      throw new Error(`native.pressTab("${item}"): ${items.length === 0 ? "no tab item" : "several tab items"} with that testID or title. Tab items: ${all.join(", ") || "none"}.`);
    }
    const screen = items[0]!;
    const host = current().all().find((n) => n.children.includes(screen))!;
    const state = tabHost(host);
    const key = screen.props.screenKey as string;
    const isRepeated = state.selected === key;
    state.selected = key;
    state.provenance++;
    const payload = { selectedScreenKey: key, provenance: state.provenance, isRepeated, hasTriggeredSpecialEffect: false, actionOrigin: "user" };
    fabric.runTask(() => {
      uiLayer?.emit(host.tag, "topTabSelected", payload);
      fabric.dispatchEvent(host, "topTabSelected", payload);
      flush();
    });
  },
  /**
   * The soft keyboard comes up, `height` dp tall (default 300): core's `Keyboard` events
   * (`KeyboardAvoidingView`, `Keyboard.isVisible()`), and animated's `keyboardHeight()` and
   * `keyboardProgress()` under a `KeyboardProvider`. Hidden again after each test.
   */
  showKeyboard: (height = 300): void => moveKeyboard(height),
  /** The soft keyboard goes away. */
  hideKeyboard: (): void => moveKeyboard(0),
  /** The app goes to `background`, comes back `active`: `AppState`'s `change`. */
  setAppState: (state: "active" | "background" | "inactive"): void => fromNative(() => stubs.setAppState(state)),
  /** A rotation or resize: `Dimensions`' `change` and `windowDimensions()`. */
  setDimensions: (dims: Parameters<typeof stubs.setDimensions>[0]): void => fromNative(() => stubs.setDimensions(dims)),
  /** The system switches to dark or light mode: `colorScheme()`. */
  setColorScheme: (scheme: "light" | "dark"): void => fromNative(() => stubs.setColorScheme(scheme)),
  /** `Vibration.vibrate` calls' patterns. */
  vibrations: stubs.vibrations,
  /** `Share.share` calls. */
  shared: stubs.shared,
  /** `ToastAndroid` messages. */
  toasts: stubs.toasts,
  /** Every permission is granted unless set here: `permissions["android.permission.CAMERA"] = "denied"`. */
  permissions: stubs.permissions,
  /** Permissions `PermissionsAndroid.request` asked for. */
  requestedPermissions: stubs.requestedPermissions,
  /**
   * The window's safe-area insets change (a notch, a rotation): every `SafeAreaProvider` gets
   * them, as native reports them, and those mounted later start with them. Zero again after
   * each test.
   */
  setSafeAreaInsets(insets: Partial<{ top: number; right: number; bottom: number; left: number }>): void {
    Object.assign(safeArea.insets, insets);
    safeArea.changed = true;
    if (!rendered) return;
    const providers = rendered.all().filter((n) => n.viewName === "RNCSafeAreaProvider");
    fromNative(() => {
      for (const provider of providers) current().fabric.dispatchEvent(provider, "topInsetsChange", safeAreaMetrics());
    });
  },
  /** The system status bar as the app last set it (`<StatusBar>`, `StatusBar.setBarStyle`): `barStyle` null until set. */
  statusBar: stubs.statusBar as Readonly<{ barStyle: string | null; hidden: boolean }>,
  /** Gives an image a size, for `Image.getSize` (an image without one fails, as one that won't load). */
  setImageSize: stubs.setImageSize,
  /** URIs `Image.prefetch` fetched; they're cached for `Image.queryCache`. */
  prefetchedImages: stubs.prefetchedImages,
};

// --- Matchers ----------------------------------------------------------------------------------

/** What Vitest gives a matcher as `this`. */
export interface MatcherContext {
  isNot: boolean;
  equals(a: unknown, b: unknown): boolean;
  utils: { printReceived(value: unknown): string; printExpected(value: unknown): string };
}
export type MatcherResult = { pass: boolean; message: () => string };

function element(received: unknown, matcher: string): TestElement {
  if (received instanceof TestElement) return received;
  throw new Error(`expect(…).${matcher}(): expected a TestElement from a query (getByText, getByTestId, …), got ${received === null ? "null" : typeof received}.`);
}

const describeElement = (el: TestElement): string => (el.mounted ? `the ${componentName(el.type)}${el.props.testID ? ` "${el.props.testID}"` : ""}` : `a view no longer on the screen (tag ${el.tag})`);

/** The element and its ancestors, nearest first. */
function* lineage(el: TestElement): Generator<FakeNode> {
  for (let node = current().find(el.tag); node; node = current().parentOf(node.tag)) yield node;
}

function stateOf(node: FakeNode): Record<string, unknown> {
  return (node.props.accessibilityState ?? {}) as Record<string, unknown>;
}

const COLOR_KEY = /color$/i;

function isDisabled(el: TestElement): boolean {
  return [...lineage(el)].some(
    (node) => stateOf(node).disabled === true || node.props.enabled === false || (node.viewName === "AndroidTextInput" && node.props.editable === false),
  );
}

/**
 * RN Testing Library's matchers, on the elements queries return: `expect(el).toBeDisabled()`.
 * The setup file adds them to Vitest's `expect`.
 */
export const matchers = {
  /** It's still on the screen (not unmounted). */
  toBeOnTheScreen(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeOnTheScreen");
    const pass = el.mounted;
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be on the screen` };
  },
  /** A user sees it: on the screen, and neither it nor an ancestor hidden (`display: "none"`, `opacity: 0`, a covered screen, `aria-hidden`). */
  toBeVisible(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeVisible");
    const pass = el.mounted && !hiddenTags().has(el.tag) && ![...lineage(el)].some((node) => node.props.opacity === 0);
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be visible` };
  },
  /** Its text (a TextInput's: its text as native has it): the whole of it, or part of it with `{ exact: false }`. */
  toHaveTextContent(this: MatcherContext, received: unknown, expected: TextMatch, options: { exact?: boolean } = {}): MatcherResult {
    const el = element(received, "toHaveTextContent");
    const text = el.text;
    const pass = typeof expected === "string" ? (options.exact === false ? text.includes(expected) : text === expected) : expected.test(text);
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to have text ${this.utils.printExpected(expected)}, it has ${this.utils.printReceived(text)}` };
  },
  /** Disabled: `disabled` in its or an ancestor's `accessibilityState` (a Pressable's text), or a TextInput with `editable={false}`. */
  toBeDisabled(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeDisabled");
    const pass = isDisabled(el);
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be disabled` };
  },
  /** Not disabled (`toBeDisabled`'s opposite). */
  toBeEnabled(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeEnabled");
    const pass = !isDisabled(el);
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be enabled` };
  },
  /** Checked: a Switch that's on, or `checked: true` in `accessibilityState` (a checkbox). */
  toBeChecked(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeChecked");
    const node = current().find(el.tag);
    const pass = !!node && (stateOf(node).checked === true || (node.viewName === "AndroidSwitch" && node.props.on === true));
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be checked` };
  },
  /** `selected: true` in `accessibilityState` (a tab, an option). */
  toBeSelected(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeSelected");
    const pass = el.mounted && stateOf(current().find(el.tag)!).selected === true;
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be selected` };
  },
  /** These style values, as native has them: colors are compared after processing (`"red"` matches red's number). */
  toHaveStyle(this: MatcherContext, received: unknown, expected: Record<string, unknown>): MatcherResult {
    const el = element(received, "toHaveStyle");
    const props = el.props;
    const wrong = Object.entries(flattenStyle(expected)).filter(([key, value]) => {
      const want = COLOR_KEY.test(key) && typeof value === "string" ? processColor(value) : value;
      return !this.equals(props[key], want);
    });
    const pass = wrong.length === 0;
    return {
      pass,
      message: () =>
        pass
          ? `expected ${describeElement(el)} not to have style ${this.utils.printExpected(expected)}`
          : `expected ${describeElement(el)} to have style ${this.utils.printExpected(expected)}; ${wrong.map(([key]) => `${key} is ${this.utils.printReceived(props[key])}`).join(", ")}`,
    };
  },
  /** A prop native has, with this value when one is given (handlers are `true`). */
  toHaveProp(this: MatcherContext, received: unknown, name: string, ...value: [unknown?]): MatcherResult {
    const el = element(received, "toHaveProp");
    const has = el.props[name] !== undefined;
    const pass = value.length === 0 ? has : has && this.equals(el.props[name], value[0]);
    return {
      pass,
      message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to have prop ${name}${value.length ? ` = ${this.utils.printExpected(value[0])}` : ""}, it has ${this.utils.printReceived(el.props[name])}`,
    };
  },
  /** The name a screen reader reads: its label, the views it's labelled by, else its text. */
  toHaveAccessibleName(this: MatcherContext, received: unknown, expected: TextMatch): MatcherResult {
    const el = element(received, "toHaveAccessibleName");
    const name = el.mounted ? nameOf(current().find(el.tag)!) : "";
    const pass = matches(name, expected);
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to have accessible name ${this.utils.printExpected(expected)}, it has ${this.utils.printReceived(name)}` };
  },
  /** A TextInput whose text (as native has it) is this. */
  toHaveDisplayValue(this: MatcherContext, received: unknown, expected: TextMatch): MatcherResult {
    const el = element(received, "toHaveDisplayValue");
    if (el.type !== "AndroidTextInput") throw new Error(`expect(…).toHaveDisplayValue(): ${describeElement(el)} isn't a TextInput.`);
    const pass = matches(el.text, expected);
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to have display value ${this.utils.printExpected(expected)}, it has ${this.utils.printReceived(el.text)}` };
  },
  /** `other` is it or inside it. */
  toContainElement(this: MatcherContext, received: unknown, other: TestElement | null): MatcherResult {
    const el = element(received, "toContainElement");
    const pass = !!other && other.mounted && [...lineage(other)].some((node) => node.tag === el.tag);
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to contain ${other ? describeElement(other) : "null"}` };
  },
  /** No children (texts included). */
  toBeEmptyElement(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeEmptyElement");
    const pass = el.mounted && current().find(el.tag)!.children.length === 0;
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be empty` };
  },
  /** `expanded: true` in `accessibilityState` (`aria-expanded`). */
  toBeExpanded(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeExpanded");
    const pass = el.mounted && stateOf(current().find(el.tag)!).expanded === true;
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be expanded` };
  },
  /** `expanded: false` in `accessibilityState` (unset is neither expanded nor collapsed). */
  toBeCollapsed(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeCollapsed");
    const pass = el.mounted && stateOf(current().find(el.tag)!).expanded === false;
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be collapsed` };
  },
  /** `busy: true` in `accessibilityState` (`aria-busy`): loading. */
  toBeBusy(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBeBusy");
    const pass = el.mounted && stateOf(current().find(el.tag)!).busy === true;
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be busy` };
  },
  /** `checked: "mixed"` in `accessibilityState` (a checkbox for some of a list). */
  toBePartiallyChecked(this: MatcherContext, received: unknown): MatcherResult {
    const el = element(received, "toBePartiallyChecked");
    const pass = el.mounted && stateOf(current().find(el.tag)!).checked === "mixed";
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to be partially checked` };
  },
  /** These keys of its `accessibilityValue` (`aria-valuenow`, …): `{ now: 3 }`, `{ text: /of 5/ }`. */
  toHaveAccessibilityValue(this: MatcherContext, received: unknown, expected: { min?: number; max?: number; now?: number; text?: TextMatch }): MatcherResult {
    const el = element(received, "toHaveAccessibilityValue");
    const value = (el.props.accessibilityValue ?? {}) as Record<string, unknown>;
    const pass = Object.entries(expected).every(([key, want]) => (key === "text" ? matches(value.text, want as TextMatch) : value[key] === want));
    return { pass, message: () => `expected ${describeElement(el)} ${pass ? "not " : ""}to have accessibility value ${this.utils.printExpected(expected)}, it has ${this.utils.printReceived(value)}` };
  },
};

export type SolidNativeMatchers<R = unknown> = {
  toBeOnTheScreen(): R;
  toBeVisible(): R;
  toHaveTextContent(text: TextMatch, options?: { exact?: boolean }): R;
  toBeDisabled(): R;
  toBeEnabled(): R;
  toBeChecked(): R;
  toBeSelected(): R;
  toHaveStyle(style: Record<string, unknown>): R;
  toHaveProp(name: string, value?: unknown): R;
  toHaveAccessibleName(name: TextMatch): R;
  toHaveDisplayValue(value: TextMatch): R;
  toContainElement(element: TestElement | null): R;
  toBeEmptyElement(): R;
  toBeExpanded(): R;
  toBeCollapsed(): R;
  toBeBusy(): R;
  toBePartiallyChecked(): R;
  toHaveAccessibilityValue(value: { min?: number; max?: number; now?: number; text?: TextMatch }): R;
};

declare module "vitest" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> extends SolidNativeMatchers<R> {}
}
