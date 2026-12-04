import { flush } from "solid-js";
import { getFabric, type FabricUIManager } from "./binding";
import { commit, HostNode } from "./host";

export interface NativeSyntheticEvent<T = Record<string, unknown>> {
  type: string;
  nativeEvent: T;
  target: HostNode;
  currentTarget: HostNode;
  stopPropagation(): void;
}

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
  let stopped = false;
  const event: NativeSyntheticEvent = {
    type,
    nativeEvent: payload,
    target: instanceHandle,
    currentTarget: instanceHandle,
    stopPropagation: () => (stopped = true),
  };
  // TODO: RN's per-event bubbling/direct config and capture phase; M1 bubbles touch and pointer events only.
  const bubbles = /^top(Touch|Pointer|Click)/.test(type);
  for (let node: HostNode | null = instanceHandle; node; node = bubbles ? node.parent : null) {
    const handler = node.handlers[handlerName] as ((e: NativeSyntheticEvent) => void) | undefined;
    if (!handler) continue;
    event.currentTarget = node;
    handler(event);
    if (stopped) break;
  }
  // Discrete events commit synchronously (docs/architecture.md §8) so the UI reflects the
  // tap in the same frame; continuous ones coalesce into the next microtask commit.
  if (!CONTINUOUS.test(type)) flushSync();
}

/** Runs pending Solid work and commits now, for discrete events and sync layout reads. */
export function flushSync(): void {
  flush();
  commit();
}

let installedOn: FabricUIManager | null = null;
const CONTINUOUS = /^top(TouchMove|PointerMove|Scroll|Layout|Wheel)/;
