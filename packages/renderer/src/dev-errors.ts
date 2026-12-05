import type { JSX } from "./jsx-runtime";

/**
 * The errors the dev overlay shows (docs/dx.md). Fed by:
 * - RN's exception handler, through the LogBox stub (./logbox-stub.ts): uncaught errors, and
 *   compile errors from Metro, which the HMR client throws.
 * - The error boundaries the renderer puts around the root and each hot component in dev
 *   (./surface.ts, ./refresh.ts): render errors, which would otherwise halt Solid.
 *
 * Cleared when Metro applies the next edit (the HMR client calls `LogBox.clearAllLogs`); the
 * boundaries then try again, so saving a fix brings the app back.
 *
 * Plain JS, no Solid: the LogBox stub loads before solid-js can be used.
 */
export interface DevError {
  id: number;
  kind: "compile" | "runtime" | "render";
  message: string;
  /** Stack frames, one per line, or the raw stack. */
  stack?: string;
}

let nextId = 1;
let errors: readonly DevError[] = [];
const listeners = new Set<(errors: readonly DevError[]) => void>();
const retries = new Set<() => void>();
let notifyQueued = false;

/**
 * Tells listeners in a microtask: errors are reported from inside Solid's computations (a
 * boundary's fallback), where the overlay mustn't write its signals.
 */
function notify(): void {
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => {
    notifyQueued = false;
    for (const listener of listeners) listener(errors);
  });
}

export function devErrors(): readonly DevError[] {
  return errors;
}

export function subscribeDevErrors(listener: (errors: readonly DevError[]) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ANSI colors, which Metro's compile errors carry.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

// A Metro bundle URL in a stack frame, down to its path: "http://10.0.2.2:8081/src/A.bundle//&platform=…:42:44" → "src/A:42:44".
const BUNDLE_URL = /https?:\/\/[^/\s]+\/([^\s?&]*?)(?:\.bundle)?\/*(?:[?&][^:\s)]*)?(:\d+:\d+)/g;
const MAX_FRAMES = 15;

function shortStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const lines = stack.replace(BUNDLE_URL, "$1$2").split("\n");
  return lines.length > MAX_FRAMES ? [...lines.slice(0, MAX_FRAMES), `… ${lines.length - MAX_FRAMES} more`].join("\n") : lines.join("\n");
}

export function reportDevError(error: Omit<DevError, "id">): void {
  errors = [...errors, { ...error, id: nextId++, message: error.message.replace(ANSI, ""), stack: shortStack(error.stack) }];
  notify();
}

/** An error a boundary caught: reported, logged, and retried when the errors are cleared. */
export function reportRenderError(error: unknown, retry: () => void): void {
  console.error(error);
  const e = error instanceof Error ? error : new Error(String(error));
  reportDevError({ kind: "render", message: `${e.name}: ${e.message}`, stack: e.stack });
  retries.add(retry);
}

/**
 * The HMR client clears the logs when an edit arrives, before Metro runs the edited modules;
 * Metro refreshes components 30 ms after running them. Retrying after that renders the new code,
 * not the old one again.
 */
export const RETRY_DELAY = 50;

export function clearDevErrors(): void {
  const pending = [...retries];
  retries.clear();
  if (errors.length > 0) {
    errors = [];
    notify();
  }
  if (pending.length > 0) setTimeout(() => pending.forEach((retry) => retry()), RETRY_DELAY);
}

/**
 * Drops compile errors: a new build has started, so they're stale; if it fails again, Metro
 * sends the error again. For Expo's HMR client, which clears the logs only for an update that
 * changes modules: saving a fix that restores the last good file sends an empty one.
 */
export function clearCompileErrors(): void {
  const rest = errors.filter((e) => e.kind !== "compile");
  if (rest.length === errors.length) return;
  errors = rest;
  notify();
}

let overlay: (() => JSX.Element) | undefined;

/** Sets the component drawn over every surface in dev (`@solid-native/core` sets its DevOverlay). */
export function setDevOverlay(component: () => JSX.Element): void {
  overlay = component;
}

export function devOverlay(): (() => JSX.Element) | undefined {
  return overlay;
}
