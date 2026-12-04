/**
 * The module `@solidjs/babel-plugin` compiles JSX against (`moduleName`, `generate: "universal"`).
 * Compiled code imports the renderer primitives and the control-flow built-ins from here.
 */
export * from "./renderer";

// Built-ins the compiler auto-imports from `moduleName`. TODO: Portal, Dynamic.
export { For, Show, Switch, Match, Loading, Reveal, Repeat, Errored } from "solid-js";

export { flushSync, registerEventTypes, type GestureResponderEvent, type NativeSyntheticEvent, type PhasedEventType, type TouchEventPayload, type TouchPoint } from "./events";
export { observeCommits, type CommitStats, type HostNode } from "./host";
export type { JSX } from "./jsx-runtime";
export { registerApp } from "./surface";
