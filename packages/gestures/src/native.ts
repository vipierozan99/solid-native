/**
 * RNGH's turbo module (react-native-gesture-handler 3.5.1, src/specs/NativeRNGestureHandlerModule.ts).
 * test/protocol.test.ts fails when the installed RNGH's specs differ from what this was written
 * against.
 */
export interface GestureHandlerModule {
  createGestureHandler(handlerName: string, handlerTag: number, config: object): void;
  attachGestureHandler(handlerTag: number, newView: number, actionType: number): void;
  setGestureHandlerConfig(handlerTag: number, config: object): void;
  updateGestureHandlerConfig(handlerTag: number, config: object): void;
  configureRelations(handlerTag: number, relations: GestureRelations): void;
  dropGestureHandler(handlerTag: number): void;
  flushOperations(): void;
  installUIRuntimeBindings(): boolean;
  getModuleId(): number;
}

/** What `configureRelations` takes: handler tags. */
export interface GestureRelations {
  waitFor: number[];
  simultaneousHandlers: number[];
  blocksHandlers: number[];
}

let module: GestureHandlerModule | undefined;
let moduleId: number | undefined;

export function gestureModule(): GestureHandlerModule {
  if (module) return module;
  const proxy = (globalThis as { nativeModuleProxy?: Record<string, unknown> }).nativeModuleProxy;
  const found = proxy?.RNGestureHandlerModule as GestureHandlerModule | undefined;
  if (!found) {
    throw new Error(
      "@vipierozan99/solid-native-gestures: react-native-gesture-handler's native module isn't linked. Add react-native-gesture-handler ~3.5.1 to the app and rebuild it.",
    );
  }
  module = found;
  return module;
}

/** The module instance's id: detectors and root views name the registry their handlers are in. */
export function getModuleId(): number {
  return (moduleId ??= gestureModule().getModuleId());
}

let nextTag = 1;

/** A new handler tag; unique per JS runtime, as RNGH's own `getNextHandlerTag`. */
export function nextHandlerTag(): number {
  return nextTag++;
}

type Operation = (module: GestureHandlerModule) => void;
let operations: Operation[] = [];
let scheduled = false;

/**
 * Queues a module call. Native applies its calls on `flushOperations`, so like RNGH's JS this
 * sends a task's calls in order, then flushes once, in a microtask: a component that creates
 * its gestures and renders their detector costs one flush.
 */
export function schedule(operation: Operation): void {
  operations.push(operation);
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(flushOperations);
}

/** Sends the queued calls now (they're sent in a microtask anyway). */
export function flushOperations(): void {
  scheduled = false;
  if (operations.length === 0) return;
  const pending = operations;
  operations = [];
  const target = gestureModule();
  for (const operation of pending) operation(target);
  target.flushOperations();
}

/** For tests: forgets the module, so the next call finds the one installed now. */
export function resetGestureModule(): void {
  module = undefined;
  moduleId = undefined;
  operations = [];
  scheduled = false;
}
