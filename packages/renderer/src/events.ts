import { flush } from "solid-js";
import { noteInput } from "./test-agent";
import { getFabric, type FabricUIManager } from "./binding";
import { commit, HostNode } from "./host";

export interface NativeSyntheticEvent<T = Record<string, unknown>> {
  type: string;
  nativeEvent: T;
  target: HostNode;
  currentTarget: HostNode;
  stopPropagation(): void;
}

/** Fabric's touch event payload (`TouchEventEmitter`); `touches` lists the touches still down. */
export interface TouchEventPayload {
  identifier: number;
  pageX: number;
  pageY: number;
  locationX: number;
  locationY: number;
  timestamp: number;
  touches: TouchPoint[];
  changedTouches: TouchPoint[];
}

export interface TouchPoint {
  identifier: number;
  pageX: number;
  pageY: number;
  locationX: number;
  locationY: number;
  target: number;
  timestamp: number;
}

/**
 * RN's press event type, kept for `onPress` and friends (built from gesture data in core's
 * press.ts). There's no responder system: gestures are @vipierozan99/solid-native-gestures (docs/gestures.md).
 */
export type GestureResponderEvent = NativeSyntheticEvent<TouchEventPayload>;

/**
 * Routes Fabric events straight to Solid handlers: the instance handle Fabric hands back is
 * our HostNode (we pass it to `createNode`), so no tag lookup is needed.
 */
export function installEventHandler(): void {
  const fabric = getFabric();
  if (installedOn === fabric) return;
  installedOn = fabric;
  fabric.registerEventHandler(dispatchEvent);
}

/** Touches, gesture state changes and typing: what tells the tests' `idle()` an input arrived. */
// A native stack's header arrow and a native tab bar's items come as their own events: taps that
// never reach JS as touches. A text input's changes and focus are the keyboard's, and a tap on a
// text input reaches JS as its focus.
const INPUT =
  /^top(Touch(Start|End|Cancel)|GestureHandler(Reanimated)?StateChange|HeaderBackButtonClicked|TabSelected|Change|Focus|Blur|SubmitEditing|KeyPress)$/;

export function dispatchEvent(
  instanceHandle: object | null,
  type: string,
  payload: Record<string, unknown>,
): void {
  if (INPUT.test(type)) noteInput();
  if (!(instanceHandle instanceof HostNode) || instanceHandle.removed) return;
  const event = createEvent(type, payload, instanceHandle);
  const phased = bubblingEventTypes.get(type);
  if (phased) {
    // As React's traverseTwoPhase: capture from the root down, then bubble back up.
    const path: HostNode[] = [];
    for (let node: HostNode | null = instanceHandle; node; node = node.parent) path.push(node);
    for (let i = path.length - 1; i >= 0 && !event.stopped; i--) callHandler(path[i]!, phased.captured, event);
    const last = phased.skipBubbling ? 1 : path.length;
    for (let i = 0; i < last && !event.stopped; i++) callHandler(path[i]!, phased.bubbled, event);
  } else {
    // Fabric normalizes names to `top<Name>`; an event no config names is direct, `on<Name>`.
    callHandler(instanceHandle, directEventTypes.get(type) ?? "on" + type.slice(3), event);
  }
  // Discrete events run Solid's pending work now (docs/architecture.md §8), so a handler's
  // writes and their effects land before the next event in the same batch is dispatched.
  // The commit stays at the end of the task: the mount waits for that step anyway, and down
  // and up often arrive in one batch, which would otherwise commit twice.
  if (!CONTINUOUS.test(type)) flush();
}

/**
 * Runs pending Solid work and commits now. Layout reads (`measure`) commit by themselves;
 * this is for code that must hand native a committed tree before the task ends.
 */
export function flushSync(): void {
  flush();
  commit();
}

export function createEvent<T>(
  type: string,
  nativeEvent: T,
  target: HostNode,
): NativeSyntheticEvent<T> & { stopped: boolean } {
  const event = {
    type,
    nativeEvent,
    target,
    currentTarget: target,
    stopped: false,
    stopPropagation: () => {
      event.stopped = true;
    },
  };
  return event;
}

/**
 * @internal Tests: the handler a direct event calls (`topRefresh` → `onRefresh`), or undefined
 * for a bubbling one, which reaches its ancestors by itself.
 */
export function directHandlerName(type: string): string | undefined {
  return bubblingEventTypes.has(type) ? undefined : (directEventTypes.get(type) ?? "on" + type.slice(3));
}

/** Calls `node`'s handler `name` with `event` retargeted to it; returns the handler's result. */
export function callHandler(node: HostNode, name: string, event: NativeSyntheticEvent<unknown>): unknown {
  const handler = node.handlers[name] as ((event: NativeSyntheticEvent<unknown>) => unknown) | undefined;
  if (!handler) return undefined;
  event.currentTarget = node;
  return handler(event);
}

/** How a bubbling event type is handled: its handler prop names, as in RN's view configs. */
export interface PhasedEventType {
  bubbled: string;
  captured: string;
  /** Capture runs through the ancestors, but only the target's bubble handler runs (pointer enter/leave). */
  skipBubbling?: boolean;
}

/**
 * Adds event types a native component dispatches, like the `bubblingEventTypes` and
 * `directEventTypes` of its RN view config. Types nobody registers are direct, with the
 * handler `on<Name>` for `top<Name>`.
 */
export function registerEventTypes(types: {
  bubbling?: Record<string, PhasedEventType>;
  direct?: Record<string, string>;
}): void {
  for (const [type, config] of Object.entries(types.bubbling ?? {})) bubblingEventTypes.set(type, config);
  for (const [type, handler] of Object.entries(types.direct ?? {})) directEventTypes.set(type, handler);
}

const phased = (name: string, skipBubbling?: boolean): PhasedEventType => ({
  bubbled: `on${name}`,
  captured: `on${name}Capture`,
  ...(skipBubbling && { skipBubbling }),
});

/**
 * RN's base view config (react-native/Libraries/NativeComponent/BaseViewConfig.{android,ios}.js),
 * both platforms: native only sends the ones it has. Everything else is direct (`topLayout`,
 * `topScroll`, ...), whose handlers are all `on<Name>`.
 */
const bubblingEventTypes = new Map<string, PhasedEventType>([
  ...["Change", "Select", "Press", "Focus", "Blur", "SubmitEditing", "EndEditing", "KeyPress", "Click"].map(
    (name) => [`top${name}`, phased(name)] as const,
  ),
  ...["Start", "Move", "End", "Cancel"].map((phase) => [`topTouch${phase}`, phased(`Touch${phase}`)] as const),
  ...["Cancel", "Down", "Move", "Up", "Out", "Over"].map((phase) => [`topPointer${phase}`, phased(`Pointer${phase}`)] as const),
  ["topPointerEnter", phased("PointerEnter", true)],
  ["topPointerLeave", phased("PointerLeave", true)],
  ["topGotPointerCapture", phased("GotPointerCapture")],
  ["topLostPointerCapture", phased("LostPointerCapture")],
]);
const directEventTypes = new Map<string, string>();

let installedOn: FabricUIManager | null = null;
const CONTINUOUS = /^top(TouchMove|PointerMove|Scroll|Layout|Wheel)/;
