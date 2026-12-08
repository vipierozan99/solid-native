import { State } from "./events";

type SetState = (handlerTag: number, state: number) => void;

function setGestureState(handlerTag: number, state: number): void {
  "worklet";
  // Installed by RNGH: synchronous on the UI runtime (when RNGH is built with worklets),
  // queued on the JS one.
  const global = globalThis as unknown as { _setGestureStateSync?: SetState; _setGestureStateAsync?: SetState };
  if (global._setGestureStateSync) global._setGestureStateSync(handlerTag, state);
  else if (global._setGestureStateAsync) global._setGestureStateAsync(handlerTag, state);
  else throw new Error("@vipierozan99/solid-native-gestures: RNGH's state bindings aren't installed on this runtime.");
}

/**
 * Drives a gesture's state by hand: a Manual gesture, or one with `manualActivation`. Call it
 * from its callbacks (JS or worklets) with `event.handlerTag`.
 */
export const GestureStateManager = {
  activate(handlerTag: number): void {
    "worklet";
    setGestureState(handlerTag, State.ACTIVE);
  },
  fail(handlerTag: number): void {
    "worklet";
    setGestureState(handlerTag, State.FAILED);
  },
  deactivate(handlerTag: number): void {
    "worklet";
    setGestureState(handlerTag, State.END);
  },
};
