import type { TouchEventPayload, TouchPoint } from "@solid-native/renderer";
import { createUIValue } from "./core";

/** What a pan's callbacks receive, in dp. */
export interface PanEvent {
  /** Movement since the touch went down. */
  translationX: number;
  translationY: number;
  /** The finger, on the screen. */
  absoluteX: number;
  absoluteY: number;
  /** dp per second, from the last two moves. */
  velocityX: number;
  velocityY: number;
}

export interface PanConfig {
  /**
   * Distance the finger must move before the pan starts. Default 0 (it starts on touch down),
   * or 10 with `axis`.
   */
  minDistance?: number;
  /**
   * Only pans along this axis: it starts once the finger has moved `minDistance` along it, more
   * than across it, and fails for this touch if it first moves that far across. A horizontal
   * pan inside a vertical list leaves vertical drags to the list.
   */
  axis?: "x" | "y";
  /**
   * Once started, keep the touch: parent scroll views can't take it over, and views inside
   * (a Pressable) get a cancel. Default true.
   */
  claim?: boolean;
  /** Worklets, run on the UI thread. */
  onStart?: (event: PanEvent) => void;
  onUpdate?: (event: PanEvent) => void;
  /** `cancelled` when the system cancelled the touch (a parent scroll view took it, ...). */
  onEnd?: (event: PanEvent, cancelled: boolean) => void;
}

/** The UI-thread touch handlers a pan is made of: spread them on a view. */
type TouchHandler = (event: TouchEventPayload, info: { tag: number }) => void;

export interface PanHandlers {
  onTouchStartUI: TouchHandler;
  onTouchMoveUI: TouchHandler;
  onTouchEndUI: TouchHandler;
  onTouchCancelUI: TouchHandler;
}

interface PanState {
  /** The finger being followed, or -1. */
  id: number;
  active: boolean;
  /** Moved off its axis first: it won't start for this touch. */
  failed: boolean;
  /** The view whose handlers these are, and whether the pan made it the responder. */
  tag: number;
  claimed: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  t: number;
  vx: number;
  vy: number;
}

const IDLE: PanState = { id: -1, active: false, failed: false, tag: -1, claimed: false, x0: 0, y0: 0, x: 0, y: 0, t: 0, vx: 0, vy: 0 };

/**
 * A one-finger pan, recognized on the UI thread from the view's touch events (`<View
 * {...pan({ onUpdate })} />`). Touches on the view's descendants count. Once started, it claims
 * the touch (see `claim`) the way RN's responder system does for a grant, through the same
 * native call; until then a parent scroll view can still take it (the pan then never starts).
 */
export function pan(config: PanConfig): PanHandlers {
  const state = createUIValue<PanState>(IDLE);
  const axis = config.axis;
  const minDistance = config.minDistance ?? (axis ? 10 : 0);
  const claim = config.claim ?? true;
  const { onStart, onUpdate, onEnd } = config;

  const point = (event: TouchEventPayload, id: number): TouchPoint | undefined => {
    "worklet";
    const changed = event.changedTouches ?? [];
    for (const touch of changed) if (id < 0 || touch.identifier === id) return touch;
    return undefined;
  };
  const describe = (s: PanState): PanEvent => {
    "worklet";
    return { translationX: s.x - s.x0, translationY: s.y - s.y0, absoluteX: s.x, absoluteY: s.y, velocityX: s.vx, velocityY: s.vy };
  };
  const responder = (tag: number, on: boolean) => {
    "worklet";
    (globalThis as unknown as { __solidUI: { setResponder(tag: number, on: boolean): void } }).__solidUI.setResponder(tag, on);
  };
  const begin = (s: PanState) => {
    "worklet";
    if (claim) {
      s.claimed = true;
      responder(s.tag, true);
    }
    onStart?.(describe(s));
  };
  const finish = (event: TouchEventPayload, cancelled: boolean) => {
    "worklet";
    const last = state();
    const touch = last.id < 0 ? undefined : point(event, last.id);
    if (!touch) return;
    // Where the finger left; the velocity stays the moves' (an up repeats the last position).
    const s = { ...last, x: touch.pageX, y: touch.pageY };
    state.set(IDLE);
    if (s.claimed) responder(s.tag, false);
    if (s.active) onEnd?.(describe(s), cancelled);
  };

  return {
    onTouchStartUI(event, info) {
      "worklet";
      if (state().id >= 0) return;
      const touch = point(event, -1);
      if (!touch) return;
      const s: PanState = {
        ...IDLE,
        id: touch.identifier,
        tag: info.tag,
        x0: touch.pageX,
        y0: touch.pageY,
        x: touch.pageX,
        y: touch.pageY,
        t: touch.timestamp,
      };
      s.active = minDistance <= 0;
      if (s.active) begin(s);
      state.set(s);
    },
    onTouchMoveUI(event) {
      "worklet";
      const previous = state();
      if (previous.id < 0) return;
      const touch = point(event, previous.id);
      if (!touch) return;
      const dt = touch.timestamp - previous.t;
      const s: PanState = {
        ...previous,
        x: touch.pageX,
        y: touch.pageY,
        t: touch.timestamp,
        vx: dt > 0 ? ((touch.pageX - previous.x) / dt) * 1000 : previous.vx,
        vy: dt > 0 ? ((touch.pageY - previous.y) / dt) * 1000 : previous.vy,
      };
      if (!s.active && !s.failed) {
        const dx = Math.abs(s.x - s.x0);
        const dy = Math.abs(s.y - s.y0);
        const along = axis === "x" ? dx : axis === "y" ? dy : Math.hypot(dx, dy);
        const across = axis === "x" ? dy : axis === "y" ? dx : 0;
        if (along >= minDistance && along > across) {
          s.active = true;
          begin(s);
        } else if (axis && across >= minDistance) {
          s.failed = true;
        }
      }
      state.set(s);
      if (s.active) onUpdate?.(describe(s));
    },
    onTouchEndUI(event) {
      "worklet";
      finish(event, false);
    },
    onTouchCancelUI(event) {
      "worklet";
      finish(event, true);
    },
  };
}
