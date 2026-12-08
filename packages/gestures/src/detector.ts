import { createContext, createSignal, onCleanup, untrack, useContext, type Accessor } from "solid-js";
import { createComponent, createElement, effect, insert, setProp, type HostNode, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { relationsOf } from "./compose";
import { routeGestureEvent, type Route } from "./events";
import { flatten, internals, routeOf, type AnyGesture } from "./gesture";
import { getModuleId, schedule } from "./native";
import { checkRootView } from "./root-check";

export interface GestureDetectorProps {
  gesture: AnyGesture;
  /** One child: the view the gesture recognizes on. A Native gesture attaches to it. */
  children: JSX.Element;
}

const DETECTOR_STYLE = { display: "contents" };

/**
 * Recognizes `gesture` (one, or a composition) on its child. RNGH's `RNGestureHandlerDetector`:
 * it takes no space of its own (`display: contents`; its shadow node lays it out as its
 * children's bounds). The gesture and its relations update when `gesture` changes.
 */
export function GestureDetector(props: GestureDetectorProps): JSX.Element {
  const node = detectorNode();
  bindGestures(node, () => props.gesture, () => []);
  insert(node, () => props.children);
  return node as unknown as JSX.Element;
}

/** A view without a native view of its own (a nested text span), and its gesture. */
export interface VirtualChild {
  viewTag: number;
  gesture: AnyGesture;
}

interface Intercepting {
  add(child: VirtualChild): void;
  remove(child: VirtualChild): void;
}

const InterceptingContext = createContext<Intercepting | null>(null);

/**
 * A detector for views that have no native view of their own: nested text spans. Its child (a
 * `<Text>`) hosts the gestures of the `VirtualGestureDetector`s inside it; RNGH hit-tests the
 * spans natively and routes their events here. `gesture` is optional: the outer text's own.
 */
export function InterceptingGestureDetector(props: {
  gesture?: AnyGesture;
  /** Virtual children given directly, besides the `VirtualGestureDetector`s inside. */
  virtualChildren?: readonly VirtualChild[];
  children: JSX.Element;
}): JSX.Element {
  const node = detectorNode();
  const [children, setChildren] = createSignal<readonly VirtualChild[]>([], { equals: false, ownedWrite: true });
  const context: Intercepting = {
    add: (child) => setChildren((list) => [...list, child]),
    remove: (child) => setChildren((list) => list.filter((entry) => entry !== child)),
  };
  bindGestures(node, () => props.gesture, () => [...(props.virtualChildren ?? []), ...children()]);
  insert(node, () =>
    createComponent(InterceptingContext as never, {
      value: context,
      get children() {
        return props.children;
      },
    }),
  );
  return node as unknown as JSX.Element;
}

/**
 * Attaches `gesture` to the view `viewTag` without a detector of its own: as a virtual child of
 * the nearest intercepting detector, the window's gesture host at the least (the root view's).
 * RNGH finds a view's handlers by its tag, also a text span's (`reactTagForTouch`), so the host
 * can be anywhere above it. For views that can't have a detector around them (text spans), or
 * shouldn't pay for one (every `<Text onPress>`). False when there's no host (no root view):
 * the gesture is never attached.
 */
export function attachVirtualGesture(viewTag: number, gesture: AnyGesture): boolean {
  const host = useContext(InterceptingContext);
  if (!host) return false;
  const child: VirtualChild = { viewTag, gesture };
  host.add(child);
  onCleanup(() => host.remove(child));
  return true;
}

/**
 * `gesture` on its child, a nested `<Text>` span, inside an `InterceptingGestureDetector`. Renders
 * the child as it is: the intercepting detector does the work.
 */
export function VirtualGestureDetector(props: { gesture: AnyGesture; children: JSX.Element }): JSX.Element {
  const context = useContext(InterceptingContext);
  if (!context) throw new Error("@vipierozan99/solid-native-gestures: a VirtualGestureDetector must be inside an InterceptingGestureDetector.");
  const child = untrack(() => resolveHost(props.children));
  if (!child) throw new Error("@vipierozan99/solid-native-gestures: a VirtualGestureDetector's child must be one native component (a <Text>).");
  let current: VirtualChild | undefined;
  effect(
    () => props.gesture,
    (gesture: AnyGesture) => {
      if (current) context.remove(current);
      current = { viewTag: child.tag, gesture };
      context.add(current);
    },
  );
  onCleanup(() => current && context.remove(current));
  return child as unknown as JSX.Element;
}

function resolveHost(value: unknown): HostNode | undefined {
  while (typeof value === "function") value = (value as () => unknown)();
  if (Array.isArray(value)) return value.length === 1 ? resolveHost(value[0]) : undefined;
  return value && typeof value === "object" && "tag" in value ? (value as HostNode) : undefined;
}

function detectorNode(): HostNode {
  checkRootView();
  const node = createElement("RNGestureHandlerDetector");
  setProp(node, "moduleId", getModuleId());
  setProp(node, "pointerEvents", "box-none");
  setProp(node, "style", DETECTOR_STYLE);
  return node;
}

/** JS: RNGH dispatches these when the handler's `dispatchesReanimatedEvents` is false. */
const JS_EVENTS = ["onGestureHandlerEvent", "onGestureHandlerStateChange", "onGestureHandlerTouchEvent"] as const;
/** UI runtime: when it's true. `@vipierozan99/solid-native-animated` listens to them there (`on<Event>UI`). */
const UI_EVENTS = ["onGestureHandlerReanimatedEventUI", "onGestureHandlerReanimatedStateChangeUI", "onGestureHandlerReanimatedTouchEventUI"] as const;

/** Keeps the detector's handler tags, virtual children, event props and relations up to date. */
function bindGestures(node: HostNode, own: Accessor<AnyGesture | undefined>, virtual: Accessor<readonly VirtualChild[]>): void {
  effect(
    () => {
      const gesture = own();
      const children = virtual();
      const singles = [...(gesture ? flatten(gesture) : []), ...children.flatMap((child) => flatten(child.gesture))];
      return {
        handlerTags: gesture ? flatten(gesture).map((single) => single.handlerTag) : [],
        virtualChildren: children.map((child) => ({ viewTag: child.viewTag, handlerTags: flatten(child.gesture).map((single) => single.handlerTag) })),
        js: singles.filter((single) => !internals(single).ui).map(routeOf),
        ui: singles.filter((single) => internals(single).ui).map(routeOf),
      };
    },
    (next: { handlerTags: number[]; virtualChildren: object[]; js: Route[]; ui: Route[] }) => {
      setProp(node, "handlerTags", next.handlerTags);
      setProp(node, "virtualChildren", next.virtualChildren);
      const js = next.js.length > 0 ? jsHandler(next.js) : undefined;
      for (const name of JS_EVENTS) setProp(node, name, js);
      const ui = next.ui.length > 0 ? uiHandler(next.ui) : undefined;
      for (const name of UI_EVENTS) setProp(node, name, ui);
    },
  );
  // Relations go after the handlers they name exist: the queue sends calls in order. Only the
  // handlers whose relations changed: a window-wide detector gains virtual children one at a
  // time (every `<Text onPress>`), and resending them all would make n mounts O(n²) calls.
  const sent = new Map<number, string>();
  effect(
    () => {
      const gesture = own();
      const relations = gesture ? relationsOf(gesture) : new Map();
      for (const child of virtual()) for (const [tag, value] of relationsOf(child.gesture)) relations.set(tag, value);
      return relations;
    },
    (relations: ReturnType<typeof relationsOf>) => {
      for (const [tag, value] of relations) {
        const key = JSON.stringify(value);
        if (sent.get(tag) === key) continue;
        sent.set(tag, key);
        schedule((module) => module.configureRelations(tag, value));
      }
      // A handler that left: it's dropped with its gesture, or configured by its next detector.
      for (const tag of sent.keys()) if (!relations.has(tag)) sent.delete(tag);
    },
  );
}

function jsHandler(routes: Route[]) {
  return (event: NativeSyntheticEvent) => routeGestureEvent(routes, event.nativeEvent);
}

function uiHandler(routes: Route[]) {
  return (payload: unknown) => {
    "worklet";
    routeGestureEvent(routes, payload);
  };
}
