import type { FakeFabric, FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { State, TouchEventType, type TouchData } from "./events";
import { flatten, type AnyGesture } from "./gesture";
import { flushOperations, resetGestureModule, type GestureHandlerModule, type GestureRelations } from "./native";

export interface FakeHandler {
  name: string;
  tag: number;
  /** The latest config (`setGestureHandlerConfig`, then `updateGestureHandlerConfig` on top). */
  config: Record<string, unknown>;
  relations?: GestureRelations;
  dropped: boolean;
  state: State;
}

const MODULE_ID = 7;

/**
 * Stands in for RNGH's native module, the way `FakeFabric` stands in for Fabric: it keeps the
 * handlers JS made (config, relations), and plays native's part in a gesture by dispatching
 * RNGH's events to the detector that has the handler, through `fabric`. Install it after the
 * `FakeFabric` (`new FakeGestureHandler(fabric).install()`).
 */
export class FakeGestureHandler implements GestureHandlerModule {
  readonly handlers = new Map<number, FakeHandler>();
  /** Every `flushOperations` call. */
  flushes = 0;
  /** Every manual state change (`GestureStateManager`), as `[tag, state]`. */
  readonly manual: [tag: number, state: number][] = [];

  /** `fabric`: where events go; default, the installed `nativeFabricUIManager` at the time. */
  constructor(private readonly given?: FakeFabric) {}

  private get fabric(): FakeFabric {
    const fabric = this.given ?? (globalThis as { nativeFabricUIManager?: FakeFabric }).nativeFabricUIManager;
    if (!fabric) throw new Error("FakeGestureHandler: no FakeFabric installed");
    return fabric;
  }

  install(): this {
    const global = globalThis as { nativeModuleProxy?: Record<string, unknown>; _setGestureStateAsync?: unknown; __fakeGestureHandler?: unknown };
    global.nativeModuleProxy = { ...global.nativeModuleProxy, RNGestureHandlerModule: this };
    global.__fakeGestureHandler = this;
    global._setGestureStateAsync = (tag: number, state: number) => void this.manual.push([tag, state]);
    resetGestureModule();
    return this;
  }

  /** The live handler of `gesture` (a single gesture or a tag); throws if there's none. */
  handler(gesture: AnyGesture | number): FakeHandler {
    flushOperations();
    const tag = typeof gesture === "number" ? gesture : flatten(gesture)[0]!.handlerTag;
    const handler = this.handlers.get(tag);
    if (!handler || handler.dropped) throw new Error(`No live gesture handler ${tag}`);
    return handler;
  }

  /** Moves the handler to `state`, dispatching the state change (with `data`) as native would. */
  setState(gesture: AnyGesture | number, state: State, data: Record<string, unknown> = {}): void {
    const handler = this.handler(gesture);
    const oldState = handler.state;
    // A disabled handler never begins.
    if (handler.config.enabled === false && oldState === State.UNDETERMINED) return;
    handler.state = state === State.END || state === State.FAILED || state === State.CANCELLED ? State.UNDETERMINED : state;
    this.dispatch(handler, "StateChange", { handlerTag: handler.tag, state, oldState, handlerData: { ...POINTER, ...data } });
  }

  /** An update while active. */
  update(gesture: AnyGesture | number, data: Record<string, unknown>): void {
    const handler = this.handler(gesture);
    this.dispatch(handler, "Event", { handlerTag: handler.tag, state: handler.state, handlerData: { ...POINTER, ...data } });
  }

  /** A touch event (`onTouches*`), for handlers whose config asked for pointer data. */
  touches(gesture: AnyGesture | number, eventType: TouchEventType, touches: Partial<TouchData>[]): void {
    const handler = this.handler(gesture);
    const all = touches.map((touch, id) => ({ id, x: 0, y: 0, absoluteX: 0, absoluteY: 0, ...touch }));
    this.dispatch(handler, "TouchEvent", {
      handlerTag: handler.tag,
      numberOfTouches: eventType === TouchEventType.TOUCHES_UP || eventType === TouchEventType.TOUCHES_CANCEL ? 0 : all.length,
      state: handler.state,
      eventType,
      allTouches: all,
      changedTouches: all,
      pointerType: 0,
    });
  }

  /** Begin, activate, end: a recognized tap. */
  tap(gesture: AnyGesture | number, data: Record<string, unknown> = {}): void {
    this.setState(gesture, State.BEGAN, data);
    this.setState(gesture, State.ACTIVE, data);
    const tag = typeof gesture === "number" ? gesture : flatten(gesture)[0]!.handlerTag;
    if (this.isLive(tag)) this.setState(gesture, State.END, data);
  }

  /** The handler tags of the detector around the committed node with `testID` (its parent). */
  tagsAround(rootTag: number, testID: string): number[] {
    const [detector] = this.fabric.findAll(
      rootTag,
      (n) => n.viewName === "RNGestureHandlerDetector" && n.children.some((child) => child.props.testID === testID),
    );
    if (!detector) throw new Error(`No detector around "${testID}"`);
    return detector.props.handlerTags as number[];
  }

  /**
   * The handler tags on `node`: the detector's directly around it, or its own as a detector's
   * virtual child (a pressable text's, on the gesture host).
   */
  tagsOn(node: FakeNode): number[] {
    for (const rootTag of this.roots()) {
      for (const detector of this.fabric.findAll(rootTag, (n) => n.viewName === "RNGestureHandlerDetector")) {
        const virtual = ((detector.props.virtualChildren as { viewTag: number; handlerTags: number[] }[] | undefined) ?? []).find(
          (child) => child.viewTag === node.tag,
        );
        if (virtual) return virtual.handlerTags;
        const tags = (detector.props.handlerTags as number[] | undefined) ?? [];
        if (tags.length && detector.children.some((child) => child.tag === node.tag)) return tags;
      }
    }
    throw new Error(`No gesture on node ${node.tag} (${node.viewName})`);
  }

  /** A finger down on a pressable (or any view with a tap around it): its tap begins. */
  pressIn(node: FakeNode, data: Record<string, unknown> = {}): void {
    this.setState(this.tagsOn(node)[0]!, State.BEGAN, data);
  }

  /** The finger lifts after `pressIn`: the tap recognizes and ends. */
  release(node: FakeNode, data: Record<string, unknown> = {}): void {
    const tag = this.tagsOn(node)[0]!;
    this.setState(tag, State.ACTIVE, data);
    // The press may have unmounted it (a Dismiss button): native sends a dropped handler nothing.
    if (this.isLive(tag)) this.setState(tag, State.END, data);
  }

  /** Whether the handler is still attached: a press can unmount the view it's on, and native sends a dropped handler nothing. */
  isLive(tag: number): boolean {
    flushOperations();
    const handler = this.handlers.get(tag);
    return handler !== undefined && !handler.dropped;
  }

  /** `pressIn`, then `release`. */
  press(node: FakeNode, data: Record<string, unknown> = {}): void {
    this.pressIn(node, data);
    this.release(node, data);
  }

  /** The detector node holding the handler (directly or as a virtual child's). */
  detectorOf(tag: number): FakeNode {
    for (const rootTag of this.roots()) {
      const [node] = this.fabric.findAll(
        rootTag,
        (n) =>
          n.viewName === "RNGestureHandlerDetector" &&
          (((n.props.handlerTags as number[] | undefined) ?? []).includes(tag) ||
            ((n.props.virtualChildren as { handlerTags: number[] }[] | undefined) ?? []).some((child) => child.handlerTags.includes(tag))),
      );
      if (node) return node;
    }
    throw new Error(`No committed detector has gesture handler ${tag}`);
  }

  private dispatch(handler: FakeHandler, kind: "Event" | "StateChange" | "TouchEvent", payload: Record<string, unknown>): void {
    const prefix = handler.config.dispatchesReanimatedEvents ? "topGestureHandlerReanimated" : "topGestureHandler";
    this.fabric.dispatchEvent(this.detectorOf(handler.tag), `${prefix}${kind}`, payload);
  }

  private roots(): number[] {
    return [...(this.fabric as unknown as { surfaces: Map<number, unknown> }).surfaces.keys()];
  }

  // --- RNGestureHandlerModule ---

  createGestureHandler(name: string, tag: number, config: object): void {
    this.handlers.set(tag, { name, tag, config: { ...config }, dropped: false, state: State.UNDETERMINED });
  }
  attachGestureHandler(): void {}
  setGestureHandlerConfig(tag: number, config: object): void {
    const handler = this.handlers.get(tag);
    if (handler) handler.config = { ...config };
  }
  updateGestureHandlerConfig(tag: number, config: object): void {
    const handler = this.handlers.get(tag);
    if (handler) Object.assign(handler.config, config);
  }
  configureRelations(tag: number, relations: GestureRelations): void {
    const handler = this.handlers.get(tag);
    if (handler) handler.relations = relations;
  }
  dropGestureHandler(tag: number): void {
    const handler = this.handlers.get(tag);
    if (handler) handler.dropped = true;
  }
  flushOperations(): void {
    this.flushes++;
  }
  installUIRuntimeBindings(): boolean {
    return true;
  }
  getModuleId(): number {
    return MODULE_ID;
  }
}

const POINTER = { x: 0, y: 0, absoluteX: 0, absoluteY: 0, numberOfPointers: 1 };

export { State, TouchEventType };
