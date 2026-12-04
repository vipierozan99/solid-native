import { getFabric } from "./binding";
import { callHandler, createEvent, type TouchEventPayload } from "./events";
import type { HostNode } from "./host";

/**
 * Minimal port of RN's gesture responder system (ResponderEventPlugin in React's renderer):
 * one node at a time owns the touch. On touch start and move, `on{Start,Move}ShouldSetResponder`
 * (capture from the root down, then bubble up) picks a candidate; the current responder can
 * refuse handing over via `onResponderTerminationRequest`. The responder gets
 * `onResponderGrant/Move/Release/Terminate`.
 *
 * Not ported yet: per-touch onResponderStart/End, touch history (needed by PanResponder),
 * releasing per touch target with multi-touch (we release when no touches remain).
 */
export function handleTouch(target: HostNode, type: string, payload: TouchEventPayload): void {
  // The responder was unmounted mid-gesture.
  if (responder && !responder.isAttached) responder = null;

  if (type === "topTouchStart" || type === "topTouchMove") {
    const candidate = negotiate(target, type === "topTouchStart" ? "Start" : "Move", payload);
    if (candidate && candidate !== responder) transfer(candidate, target, payload);
  }

  if (!responder) return;
  const event = createEvent(type, payload, target);
  if (type === "topTouchMove") {
    callHandler(responder, "onResponderMove", event);
  } else if (type === "topTouchEnd" && !payload.touches?.length) {
    const released = responder;
    clear();
    callHandler(released, "onResponderRelease", event);
  } else if (type === "topTouchCancel") {
    // Native took the touch over (e.g. a scroll view started scrolling).
    const terminated = responder;
    clear();
    callHandler(terminated, "onResponderTerminate", event);
  }
}

function negotiate(target: HostNode, phase: "Start" | "Move", payload: TouchEventPayload): HostNode | null {
  // Like RN: with a responder, only its ancestors may take over (starting at the common
  // ancestor of the target and the responder, skipping the responder itself).
  let start: HostNode | null = target;
  if (responder) {
    start = commonAncestor(target, responder);
    if (start === responder) start = responder.parent;
  }
  const path: HostNode[] = [];
  for (let node = start; node; node = node.parent) path.push(node);

  const event = createEvent(`top${phase}ShouldSetResponder`, payload, target);
  for (let i = path.length - 1; i >= 0; i--) {
    if (callHandler(path[i]!, `on${phase}ShouldSetResponderCapture`, event) === true) return path[i]!;
  }
  for (const node of path) {
    if (callHandler(node, `on${phase}ShouldSetResponder`, event) === true) return node;
  }
  return null;
}

function transfer(next: HostNode, target: HostNode, payload: TouchEventPayload): void {
  if (responder) {
    const current = responder;
    // No handler means the current responder lets go, as in RN.
    const allowed =
      !current.handlers.onResponderTerminationRequest ||
      callHandler(current, "onResponderTerminationRequest", createEvent("topResponderTerminationRequest", payload, target)) === true;
    if (!allowed) {
      callHandler(next, "onResponderReject", createEvent("topResponderReject", payload, target));
      return;
    }
    clear();
    callHandler(current, "onResponderTerminate", createEvent("topResponderTerminate", payload, target));
  }
  responder = next;
  const blockNativeResponder = callHandler(next, "onResponderGrant", createEvent("topResponderGrant", payload, target)) === true;
  if (next.shadow) getFabric().setIsJSResponder(next.shadow, true, blockNativeResponder);
}

function clear(): void {
  if (responder?.shadow) getFabric().setIsJSResponder(responder.shadow, false, false);
  responder = null;
}

function commonAncestor(a: HostNode, b: HostNode): HostNode | null {
  const ancestors = new Set<HostNode>();
  for (let node: HostNode | null = a; node; node = node.parent) ancestors.add(node);
  for (let node: HostNode | null = b; node; node = node.parent) if (ancestors.has(node)) return node;
  return null;
}

let responder: HostNode | null = null;
