/**
 * The layout animator's and the mount pipeline's trace (`app.startTrace()`, `app.takeTrace()`):
 * what native drew for each flight, frame by frame, and the overlay's z-order. Times are ms on
 * native's steady clock; rects are dp, `[x, y, width, height]`.
 */

export type Rect = [x: number, y: number, width: number, height: number];

/** A view as the animator sent it: its frame, and the props a flight sets. */
export interface TracedView {
  frame: Rect;
  opacity?: number;
  /** Its typed transform is the identity. */
  transformIdentity?: boolean;
  /** The raw props among those (what Android applies, as an update: an absent key keeps its last value). */
  raw?: { opacity?: number; transform?: unknown };
}

export interface StartEvent {
  type: "start";
  time: number;
  tag: number;
  surface: number;
  parent: number;
  shared: boolean;
  /** Flown in the overlay. */
  lifted: boolean;
  /** A new target for a view already animating. */
  retarget: boolean;
  kind: "frame" | "morph" | "crossfade";
  /** Its own clock, a progress value, or its screen's transition. */
  driver: "clock" | "progress" | "screen";
  from: Rect;
  to: Rect;
  /** A crossfade's counterpart: `kept` when Fabric deleted it, so copies of it fly. */
  partner?: { tag: number; kept: boolean };
}

export interface FrameEvent {
  type: "frame";
  time: number;
  tag: number;
  /** Where it is, in its parent's coordinates (its view may sit elsewhere, scaled there). */
  rect: Rect;
  /** A morph's or crossfade's progress, 0 to 1. */
  t: number;
  view: TracedView;
  partner?: { tag: number; kept: boolean; rect: Rect; view: TracedView };
}

export interface EndEvent {
  type: "end";
  time: number;
  tag: number;
  /** It ran to the end (else its view was deleted). For a partner: it landed (else, kept, it went). */
  landed: boolean;
  shared?: boolean;
  lifted?: boolean;
  /** A crossfade partner's end: the view it flew with. */
  partnerOf?: number;
  kept?: boolean;
  /** What it lands with. */
  view?: TracedView;
}

export interface OverlayEvent {
  type: "overlay";
  time: number;
  surface: number;
  /** Bottom to top. A kept view shows as its copy's tag (see `copies`). */
  children: number[];
  /** Copy tag → the kept view's tag. */
  copies: Record<string, number>;
}

export type TraceEvent = StartEvent | FrameEvent | EndEvent | OverlayEvent;

export class Trace {
  constructor(readonly events: readonly TraceEvent[]) {}

  starts(tag: number): StartEvent[] {
    return this.events.filter((e): e is StartEvent => e.type === "start" && e.tag === tag);
  }

  frames(tag: number): FrameEvent[] {
    return this.events.filter((e): e is FrameEvent => e.type === "frame" && e.tag === tag);
  }

  /** The end of `tag`'s flight, or of its flight as `partnerOf`'s partner. */
  ends(tag: number, partnerOf?: number): EndEvent[] {
    return this.events.filter((e): e is EndEvent => e.type === "end" && e.tag === tag && e.partnerOf === partnerOf);
  }

  overlays(): OverlayEvent[] {
    return this.events.filter((e): e is OverlayEvent => e.type === "overlay");
  }

  /** An overlay event's children as the views they stand for (a copy as its view's tag), bottom to top. */
  static views(overlay: OverlayEvent): number[] {
    return overlay.children.map((tag) => overlay.copies[String(tag)] ?? tag);
  }
}
