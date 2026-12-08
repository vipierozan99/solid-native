import { flatten, internals, isComposed, type AnyGesture, type ComposedGesture, type ComposedType } from "./gesture";
import type { GestureRelations } from "./native";

function compose(type: ComposedType, gestures: AnyGesture[]): ComposedGesture {
  // Same-type nesting flattens: simultaneous(a, simultaneous(b, c)) is simultaneous(a, b, c).
  const flat = gestures.flatMap((gesture) => (isComposed(gesture) && gesture.type === type ? gesture.gestures : [gesture]));
  const handlerTags = flat.flatMap((gesture) => flatten(gesture).map((single) => single.handlerTag));
  if (new Set(handlerTags).size !== handlerTags.length) {
    throw new Error("@vipierozan99/solid-native-gestures: a gesture can be used only once in a composition.");
  }
  return { type, gestures: flat, handlerTags };
}

/** All of them can be active at once (a pinch and a rotation). */
export function simultaneous(...gestures: AnyGesture[]): ComposedGesture {
  return compose("simultaneous", gestures);
}

/** In priority order: each one waits for the ones before it to fail (a double tap before a tap). */
export function exclusive(...gestures: AnyGesture[]): ComposedGesture {
  return compose("exclusive", gestures);
}

/** The first to activate cancels the others. What gestures on one view do by default. */
export function competing(...gestures: AnyGesture[]): ComposedGesture {
  return compose("competing", gestures);
}

function tags(gestures: AnyGesture | readonly AnyGesture[] | undefined): number[] {
  if (!gestures) return [];
  const list = Array.isArray(gestures) ? (gestures as readonly AnyGesture[]) : [gestures as AnyGesture];
  return list.flatMap((gesture) => flatten(gesture).map((single) => single.handlerTag));
}

/** A single gesture's own relations, from its config. Reads the config (tracked). */
function ownRelations(gesture: AnyGesture & { handlerTag: number }): GestureRelations {
  const { config } = internals(gesture as never);
  return {
    simultaneousHandlers: tags(config.simultaneousWith),
    waitFor: tags(config.requireToFail),
    blocksHandlers: tags(config.block),
  };
}

/**
 * Every handler's relations in `gesture`: its own plus the composition's, as RNGH 3's
 * `configureRelations` (src/v3/detectors/utils.ts). Simultaneous groups make their members
 * simultaneous with each other; exclusive groups make each member wait for the earlier ones.
 */
export function relationsOf(gesture: AnyGesture): Map<number, GestureRelations> {
  const byTag = new Map<number, GestureRelations>();
  if (!isComposed(gesture)) {
    byTag.set(gesture.handlerTag, ownRelations(gesture));
    return byTag;
  }
  const simultaneousHandlers = new Set<number>();
  if (gesture.type === "simultaneous") for (const tag of gesture.handlerTags) simultaneousHandlers.add(tag);
  traverse(gesture, byTag, simultaneousHandlers, []);
  return byTag;
}

function traverse(node: AnyGesture, byTag: Map<number, GestureRelations>, simultaneous: Set<number>, waitFor: number[]): void {
  if (!isComposed(node)) {
    const own = ownRelations(node);
    byTag.set(node.handlerTag, {
      simultaneousHandlers: [...own.simultaneousHandlers, ...simultaneous],
      waitFor: [...own.waitFor, ...waitFor],
      blocksHandlers: own.blocksHandlers,
    });
    return;
  }
  for (const child of node.gestures) {
    if (isComposed(child)) {
      // A simultaneous group inside another kind: its members are simultaneous among themselves.
      if (node.type !== "simultaneous" && child.type === "simultaneous") for (const tag of child.handlerTags) simultaneous.add(tag);
      // Another kind inside a simultaneous group: its members aren't simultaneous with each other.
      if (node.type === "simultaneous" && child.type !== "simultaneous") for (const tag of child.handlerTags) simultaneous.delete(tag);
      const length = waitFor.length;
      traverse(child, byTag, simultaneous, waitFor);
      if (child.type === "simultaneous" && node.type !== "simultaneous") for (const tag of node.handlerTags) simultaneous.delete(tag);
      if (child.type !== "simultaneous" && node.type === "simultaneous") for (const tag of node.handlerTags) simultaneous.add(tag);
      if (node.type === "exclusive") waitFor.push(...child.handlerTags);
      if (child.type === "exclusive" && node.type !== "exclusive") waitFor.length = length;
    } else {
      // Never simultaneous with itself.
      const removed = simultaneous.delete(child.handlerTag);
      traverse(child, byTag, simultaneous, waitFor);
      if (removed) simultaneous.add(child.handlerTag);
      if (node.type === "exclusive") waitFor.push(child.handlerTag);
    }
  }
}
