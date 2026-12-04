import { flush } from "solid-js";
import { getFabric, type FabricUIManager } from "./binding";
import { commit, HostNode } from "./host";
import { handleTouch } from "./responder";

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

/** What responder handlers (`onResponderGrant`, ...) receive, as in RN. */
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

export function dispatchEvent(
  instanceHandle: object | null,
  type: string,
  payload: Record<string, unknown>,
): void {
  if (!(instanceHandle instanceof HostNode)) return;
  // Fabric normalizes names to `top<Name>`; handlers are `on<Name>`.
  const handlerName = "on" + type.slice(3);
  const event = createEvent(type, payload, instanceHandle);
  // TODO: RN's per-event bubbling/direct config and capture phase; M1 bubbles touch and pointer events only.
  const bubbles = /^top(Touch|Pointer|Click)/.test(type);
  for (let node: HostNode | null = instanceHandle; node; node = bubbles ? node.parent : null) {
    if (!node.handlers[handlerName]) continue;
    callHandler(node, handlerName, event);
    if (event.stopped) break;
  }
  if (type.startsWith("topTouch")) handleTouch(instanceHandle, type, payload as unknown as TouchEventPayload);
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

/** Calls `node`'s handler `name` with `event` retargeted to it; returns the handler's result. */
export function callHandler(node: HostNode, name: string, event: NativeSyntheticEvent<unknown>): unknown {
  const handler = node.handlers[name] as ((event: NativeSyntheticEvent<unknown>) => unknown) | undefined;
  if (!handler) return undefined;
  event.currentTarget = node;
  return handler(event);
}

let installedOn: FabricUIManager | null = null;
const CONTINUOUS = /^top(TouchMove|PointerMove|Scroll|Layout|Wheel)/;
