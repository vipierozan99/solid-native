/** RNGH's handler states (src/State.ts). */
export const State = {
  UNDETERMINED: 0,
  FAILED: 1,
  BEGAN: 2,
  CANCELLED: 3,
  ACTIVE: 4,
  END: 5,
} as const;
export type State = (typeof State)[keyof typeof State];

/** RNGH's touch event types (src/TouchEventType.ts). */
export const TouchEventType = {
  UNDETERMINED: 0,
  TOUCHES_DOWN: 1,
  TOUCHES_MOVE: 2,
  TOUCHES_UP: 3,
  TOUCHES_CANCEL: 4,
} as const;
export type TouchEventType = (typeof TouchEventType)[keyof typeof TouchEventType];

/** A callback's event: the handler's data, flattened, with its tag. */
export type GestureEvent<Data = Record<string, unknown>> = { handlerTag: number } & Data;
/** `onDeactivate` and `onFinalize`: `canceled` when it failed or was cancelled rather than ended. */
export type GestureEndEvent<Data = Record<string, unknown>> = GestureEvent<Data> & { canceled: boolean };

export interface TouchData {
  id: number;
  x: number;
  y: number;
  absoluteX: number;
  absoluteY: number;
}

/** `onTouches*`: the pointers, relative to the view (`x`, `y`) and the screen (`absolute*`). */
export interface GestureTouchEvent {
  handlerTag: number;
  numberOfTouches: number;
  state: State;
  eventType: TouchEventType;
  allTouches: TouchData[];
  changedTouches: TouchData[];
  pointerType: number;
}

export interface GestureCallbacks<Begin = Record<string, unknown>, Active = Begin> {
  /** The touch went down on the view: the handler may become active. */
  onBegin?: (event: GestureEvent<Begin>) => void;
  /** The gesture was recognized. */
  onActivate?: (event: GestureEvent<Active>) => void;
  /** Each change while active. */
  onUpdate?: (event: GestureEvent<Active>) => void;
  /** It stopped being active: ended, or cancelled (`canceled`). */
  onDeactivate?: (event: GestureEndEvent<Active>) => void;
  /** After every gesture that began, active or not. */
  onFinalize?: (event: GestureEndEvent<Begin>) => void;
  onTouchesDown?: (event: GestureTouchEvent) => void;
  onTouchesMove?: (event: GestureTouchEvent) => void;
  onTouchesUp?: (event: GestureTouchEvent) => void;
  onTouchesCancel?: (event: GestureTouchEvent) => void;
}

export const CALLBACKS = [
  "onBegin",
  "onActivate",
  "onUpdate",
  "onDeactivate",
  "onFinalize",
  "onTouchesDown",
  "onTouchesMove",
  "onTouchesUp",
  "onTouchesCancel",
] as const;

/** Which `change*` fields a kind adds to its active events, from the previous update. */
export const Change = { None: 0, Translation: 1, Scale: 2, Rotation: 3, Position: 4 } as const;
export type Change = (typeof Change)[keyof typeof Change];

/** One handler a detector routes events to. */
export interface Route {
  tag: number;
  change: Change;
  callbacks: GestureCallbacks<never, never>;
}

/** The raw event: `{handlerTag, state, oldState?, handlerData}`, or a touch event. */
interface RawEvent {
  handlerTag: number;
  state: number;
  oldState?: number;
  handlerData?: Record<string, number>;
  eventType?: number;
  allTouches?: unknown;
}

type Callback = ((event: unknown) => void) | undefined;

// The worklets plugin makes each worklet a factory called at module load with what it
// closes over: worklets used by another must be declared before it, or it gets undefined.

/** Adds the `change*` fields of an update: the difference from the previous update, if any. */
function addChange(change: Change, data: Record<string, unknown>, previous: Record<string, number> | undefined): void {
  "worklet";
  const at = data as Record<string, number>;
  if (change === Change.Translation) {
    data.changeX = previous ? at.translationX! - previous.translationX! : at.translationX;
    data.changeY = previous ? at.translationY! - previous.translationY! : at.translationY;
  } else if (change === Change.Scale) {
    data.scaleChange = previous ? at.scale! / previous.scale! : at.scale;
  } else if (change === Change.Rotation) {
    data.rotationChange = previous ? at.rotation! - previous.rotation! : at.rotation;
  } else if (change === Change.Position) {
    data.changeX = previous ? at.x! - previous.x! : 0;
    data.changeY = previous ? at.y! - previous.y! : 0;
  }
}

/** The `change*` fields of activation and deactivation events: no change. */
function fillChange(change: Change, data: Record<string, unknown>): void {
  "worklet";
  if (change === Change.Translation || change === Change.Position) {
    data.changeX = 0;
    data.changeY = 0;
  } else if (change === Change.Scale) {
    data.scaleChange = 1;
  } else if (change === Change.Rotation) {
    data.rotationChange = 0;
  }
}

/**
 * Runs an event's callbacks, as RNGH 3's `eventHandler` (src/v3/hooks/callbacks/eventHandler.ts):
 * the same in JS and, as a worklet, on the UI runtime. The previous update per handler (for
 * `changeX` and the like) is kept on the runtime the events arrive on.
 */
export function routeGestureEvent(routes: readonly Route[], raw: unknown): void {
  "worklet";
  const event = raw as RawEvent;
  let route: Route | undefined;
  for (const candidate of routes) if (candidate.tag === event.handlerTag) route = candidate;
  if (!route) return;
  const callbacks = route.callbacks as Record<string, Callback>;
  const global = globalThis as unknown as { __solidGestureLast?: Record<number, Record<string, number> | undefined> };
  const last = (global.__solidGestureLast ??= {});

  if (event.allTouches !== undefined) {
    const name =
      event.eventType === TouchEventType.TOUCHES_DOWN
        ? "onTouchesDown"
        : event.eventType === TouchEventType.TOUCHES_MOVE
          ? "onTouchesMove"
          : event.eventType === TouchEventType.TOUCHES_UP
            ? "onTouchesUp"
            : event.eventType === TouchEventType.TOUCHES_CANCEL
              ? "onTouchesCancel"
              : undefined;
    if (name) callbacks[name]?.(event);
    return;
  }

  const data: Record<string, unknown> = { handlerTag: event.handlerTag };
  const handlerData = event.handlerData ?? {};
  for (const key in handlerData) data[key] = handlerData[key];

  if (event.oldState === undefined) {
    // An update while active.
    if (event.handlerData === undefined) return;
    addChange(route.change, data, last[event.handlerTag]);
    last[event.handlerTag] = handlerData;
    callbacks.onUpdate?.(data);
    return;
  }

  const { state, oldState } = event;
  if (oldState === State.UNDETERMINED && state === State.BEGAN) {
    callbacks.onBegin?.(data);
  } else if ((oldState === State.BEGAN || oldState === State.UNDETERMINED) && state === State.ACTIVE) {
    fillChange(route.change, data);
    callbacks.onActivate?.(data);
  } else if (oldState !== state && (state === State.END || state === State.FAILED || state === State.CANCELLED)) {
    data.canceled = state === State.FAILED || state === State.CANCELLED;
    if (oldState === State.ACTIVE) {
      fillChange(route.change, data);
      callbacks.onDeactivate?.(data);
    }
    callbacks.onFinalize?.(data);
    last[event.handlerTag] = undefined;
  }
}
