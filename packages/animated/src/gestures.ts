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
  /** Distance the finger must move before the pan starts. Default 0: it starts on touch down. */
  minDistance?: number;
  /** Worklets, run on the UI thread. */
  onStart?: (event: PanEvent) => void;
  onUpdate?: (event: PanEvent) => void;
  /** `cancelled` when the system cancelled the touch (a parent scroll view took it, ...). */
  onEnd?: (event: PanEvent, cancelled: boolean) => void;
}

/** The UI-thread touch handlers a pan is made of: spread them on a view. */
export interface PanHandlers {
  onTouchStartUI: (event: TouchEventPayload) => void;
  onTouchMoveUI: (event: TouchEventPayload) => void;
  onTouchEndUI: (event: TouchEventPayload) => void;
  onTouchCancelUI: (event: TouchEventPayload) => void;
}

interface PanState {
  /** The finger being followed, or -1. */
  id: number;
  active: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  t: number;
  vx: number;
  vy: number;
}

const IDLE: PanState = { id: -1, active: false, x0: 0, y0: 0, x: 0, y: 0, t: 0, vx: 0, vy: 0 };

/**
 * A one-finger pan, recognized on the UI thread from the view's touch events (`<View
 * {...pan({ onUpdate })} />`). Touches on the view's descendants count. It doesn't take part in
 * JS's responder system: it doesn't claim the touch, and a parent scroll view can still take it
 * (the pan then ends, cancelled).
 */
export function pan(config: PanConfig): PanHandlers {
  const state = createUIValue<PanState>(IDLE);
  const minDistance = config.minDistance ?? 0;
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
  const finish = (event: TouchEventPayload, cancelled: boolean) => {
    "worklet";
    const s = state();
    if (s.id < 0 || !point(event, s.id)) return;
    state.set(IDLE);
    if (s.active) onEnd?.(describe(s), cancelled);
  };

  return {
    onTouchStartUI(event) {
      "worklet";
      if (state().id >= 0) return;
      const touch = point(event, -1);
      if (!touch) return;
      const s: PanState = { ...IDLE, id: touch.identifier, x0: touch.pageX, y0: touch.pageY, x: touch.pageX, y: touch.pageY, t: touch.timestamp };
      s.active = minDistance <= 0;
      state.set(s);
      if (s.active) onStart?.(describe(s));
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
      const starting = !s.active && Math.hypot(s.x - s.x0, s.y - s.y0) >= minDistance;
      if (starting) s.active = true;
      state.set(s);
      if (starting) onStart?.(describe(s));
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
