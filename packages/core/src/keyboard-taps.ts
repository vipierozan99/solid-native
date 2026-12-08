import { createContext } from "solid-js";
import type { HostNode, NativeSyntheticEvent, TouchEventPayload } from "@vipierozan99/solid-native-renderer";
import { Keyboard } from "./keyboard";
import { focusedInput, isTextInput } from "./text-input";

/**
 * RN's `keyboardShouldPersistTaps`: what a tap in a scroll view does while the keyboard is up.
 * `never` (default): it only hides the keyboard; nothing inside presses. `handled`: it hides
 * the keyboard unless a press inside took the touch. `always`: the keyboard stays. `true` is
 * `always`, `false` is `never`.
 */
export type KeyboardShouldPersistTaps = "never" | "always" | "handled" | boolean;

/** What presses inside a scroll view ask of it (press.ts). */
export interface KeyboardTaps {
  /** This touch only hides the keyboard: presses ignore it (`never`, with the keyboard up). */
  consumes(): boolean;
  /** A press inside took this touch (`handled` keeps the keyboard up then). */
  handled(): void;
  /**
   * A native control inside gave up this touch (`consumes`) after its gesture activated on
   * touch down: RNGH cancelled the scroll view's touch then, so it won't see the tap end. Hides
   * the keyboard now.
   */
  yielded(): void;
}

export const KeyboardTapsContext = createContext<KeyboardTaps | null>(null);

/** Farther than this from where it went down, a touch isn't a tap (it scrolls). */
const TAP_SLOP = 10;

type TouchEvent = NativeSyntheticEvent<TouchEventPayload> & { keyboardTapsClaimed?: boolean };

export interface KeyboardTapHandlers {
  onTouchStart(event: NativeSyntheticEvent): void;
  onTouchMove(event: NativeSyntheticEvent): void;
  onTouchEnd(event: NativeSyntheticEvent): void;
  onTouchCancel(event: NativeSyntheticEvent): void;
}

/**
 * A scroll view's taps while the keyboard is up, from its raw touch events (docs/gestures.md,
 * "Keyboard taps"): RN's scroll view claims the responder for them, and there's no responder
 * here. A touch that ends near where it began, without native cancelling it, is a tap; a press
 * inside that took it says so through `KeyboardTapsContext`.
 */
export function createKeyboardTaps(mode: () => KeyboardShouldPersistTaps | undefined): { taps: KeyboardTaps; handlers: KeyboardTapHandlers } {
  const persist = () => {
    const value = mode();
    return value === true ? "always" : value === false || value == null ? "never" : value;
  };
  let down = false;
  let handled = false;
  let startX = 0;
  let startY = 0;
  let focusedAtStart: HostNode | null = null;

  const taps: KeyboardTaps = {
    consumes: () => persist() === "never" && dismissible(),
    // Reset once the touch is decided, not when it starts: the press's gesture may begin before
    // the scroll view hears the touch start.
    handled: () => void (handled = true),
    yielded: () => Keyboard.dismiss(),
  };

  const handlers: KeyboardTapHandlers = {
    onTouchStart(e) {
      const event = e as unknown as TouchEvent;
      // A scroll view inside this one has it.
      if (event.keyboardTapsClaimed) return;
      event.keyboardTapsClaimed = true;
      // A text input under the finger takes focus itself, and the keyboard goes to it.
      down = event.nativeEvent.touches.length <= 1 && persist() !== "always" && dismissible() && !isTextInput(event.target);
      if (!down) return;
      startX = event.nativeEvent.pageX;
      startY = event.nativeEvent.pageY;
      focusedAtStart = focusedInput();
    },
    onTouchMove(e) {
      const { pageX, pageY } = (e as unknown as TouchEvent).nativeEvent;
      if (down && Math.hypot(pageX - startX, pageY - startY) > TAP_SLOP) down = false;
    },
    onTouchCancel() {
      down = handled = false;
    },
    onTouchEnd() {
      if (!down) {
        handled = false;
        return;
      }
      down = false;
      // After the gesture events of the same touch, which can come in the same batch.
      setTimeout(() => {
        const keep = persist() === "handled" && handled;
        handled = false;
        // The tap focused another input: the keyboard is for it now.
        if (keep || focusedInput() !== focusedAtStart) return;
        Keyboard.dismiss();
      }, 0);
    },
  };
  return { taps, handlers };
}

/** A text input has focus, and the keyboard is up (RN's `keyboardIsDismissible`). */
function dismissible(): boolean {
  return focusedInput() != null && Keyboard.isVisible();
}
