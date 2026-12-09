/// <reference path="./react-native.d.ts" />
/// <reference path="./react-native-style.d.ts" />
/// <reference path="./normalize-colors.d.ts" />
/**
 * The module `@solidjs/babel-plugin` compiles JSX against (`moduleName`, `generate: "universal"`).
 * Compiled code imports the renderer primitives and the control-flow built-ins from here.
 */
export * from "./renderer";

// Built-ins the compiler auto-imports from `moduleName`. TODO: Portal, Dynamic.
export { For, Show, Switch, Match, Loading, Reveal, Repeat, Errored } from "solid-js";

export { directHandlerName, flushSync, registerEventTypes, type GestureResponderEvent, type NativeSyntheticEvent, type PhasedEventType, type TouchEventPayload, type TouchPoint } from "./events";
export {
  afterCommit,
  beforeCommit,
  isUIValue,
  observeCommits,
  registerPropHandler,
  setFrozen,
  setTransitionStyle,
  setUIPropsHandler,
  enableNativeEvent,
  uiThread,
  surfaceOverlays,
  uiEventType,
  whenCreated,
  type CommitStats,
  type EnterContext,
  type EnterHandler,
  type ExitContext,
  type ExitHandler,
  type HostNode,
  type LayoutRect,
  type PresenceMode,
  type PropHandler,
  type UIPropsHandler,
  type UIThread,
} from "./host";
export { flattenStyle, processColor, registerViewProps, type ViewPropsConfig } from "./props";
export type { MeasureCallback, MeasureInWindowCallback, MeasureLayoutCallback } from "./binding";
export type { JSX } from "./jsx-runtime";
export { setStyleProcessor } from "./style";
export { cleanupWithOwner, evaluatingModule } from "./module-scope";
export { addIdleCheck, addTestProbe, type TestDiagnostic, type TestNode } from "./test-agent";
export { registerApp } from "./surface";
export { setSurfaceWrapper } from "./wrapper";
export { devErrors, subscribeDevErrors, clearDevErrors, setDevOverlay, setSymbolicator, type DevError, type StackFrame, type CodeFrame, type Symbolicator } from "./dev-errors";
export { devWarn, diagnosticUrl, installDiagnostics, isHandler, muteDevWarnings, resetDevWarnings, type DevWarnOptions, type SolidNativeCode } from "./diagnostics";
