import type { JSX } from "./jsx-runtime";

/**
 * The errors the dev overlay shows (docs/dx.md). Fed by:
 * - RN's exception handler, through the LogBox stub (./logbox-stub.ts): uncaught errors, and
 *   compile errors from Metro, which the HMR client throws.
 * - The error boundaries the renderer puts around the root and each hot component in dev
 *   (./surface.ts, ./refresh.ts): render errors, which would otherwise halt Solid.
 * - `OBSERVE.diagnostics` (./diagnostics.ts): Solid's warnings and Solid Native's, as `warning`s.
 *
 * Cleared when Metro applies the next edit (the HMR client calls `LogBox.clearAllLogs`); the
 * boundaries then try again, so saving a fix brings the app back.
 *
 * Plain JS, no Solid: the LogBox stub loads before solid-js can be used.
 */
export interface DevError {
  id: number;
  /** `warning`: a diagnostic, Solid's or Solid Native's (docs/diagnostics.md). It doesn't open the overlay. */
  kind: "compile" | "runtime" | "render" | "warning";
  message: string;
  /** A warning's diagnostic code (`STRICT_READ_UNTRACKED`, `SN_INVALID_COLOR`). */
  code?: string;
  /** A warning's component path, outermost first. */
  ownerPath?: readonly string[];
  /** Where a warning's component is written, `file:line:col`. */
  loc?: string;
  /** A warning's docs. */
  url?: string;
  /** An advisory warning (`info`): worth knowing, not presumed a mistake. */
  advisory?: boolean;
  /** The raw stack, shortened: shown until `frames` arrive, or if they don't. */
  stack?: string;
  /** The stack mapped to source by Metro, paths relative to the project. */
  frames?: readonly StackFrame[];
  /** Source around the first frame in the app's code (not collapsed), from Metro. */
  codeFrame?: CodeFrame;
}

export interface StackFrame {
  methodName: string;
  file: string | null;
  lineNumber: number | null;
  column: number | null;
  /** A framework frame (node_modules, @solid-native's packages): hidden until asked for. */
  collapse?: boolean;
}

export interface CodeFrame {
  fileName: string;
  content: string;
}

/**
 * Maps bundle positions to source: RN's parseErrorStack and symbolicateStackTrace, which posts
 * to Metro's /symbolicate (setup.ts installs it in dev). Injected: tests have no Metro.
 */
export interface Symbolicator {
  parse(stack: string): StackFrame[];
  symbolicate(frames: StackFrame[]): Promise<{ stack: StackFrame[]; codeFrame?: { fileName: string; content: string } | null }>;
}

let symbolicator: Symbolicator | undefined;

export function setSymbolicator(next: Symbolicator | undefined): void {
  symbolicator = next;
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

let warningBadge = true;

/** Whether the dev overlay shows its badge for new warnings (docs/diagnostics.md). */
export function devWarningBadge(): boolean {
  return warningBadge;
}

/**
 * Shows or hides the dev overlay's warnings badge. The e2e driver hides it, as Detox hides
 * LogBox: the badge sits over the app (a bottom tab bar) and would take a test's taps. Warnings
 * are still collected, and reach `OBSERVE.diagnostics` and the console.
 */
export function setDevWarningBadge(shown: boolean): void {
  warningBadge = shown;
  notify();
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

/**
 * Reports an error. `frames` (bundle positions, as RN's exception handler gives them) or `stack`
 * (a raw stack, parsed here) are symbolicated in the background; the error shows its raw stack
 * meanwhile.
 */
export function reportDevError(error: { kind: DevError["kind"]; message: string; stack?: string; frames?: readonly StackFrame[] }): void {
  const id = nextId++;
  errors = [...errors, { id, kind: error.kind, message: error.message.replace(ANSI, ""), stack: shortStack(error.stack) }];
  notify();
  void symbolicateError(id, error.frames, error.stack);
}

/** Warnings kept, newest: a loop that warns on every run mustn't grow the list for ever. */
const MAX_WARNINGS = 50;

/** Reports a diagnostic to the overlay, as a warning (./diagnostics.ts subscribes it to Solid's). */
export function reportDevWarning(warning: { code: string; message: string; ownerPath?: readonly string[]; loc?: string; url?: string; advisory?: boolean }): void {
  const kept = errors.filter((e) => e.kind === "warning");
  // Solid warns each time the code runs: the same warning from the same place is one entry.
  const same = (e: DevError) => e.code === warning.code && e.message === warning.message && e.loc === warning.loc && e.ownerPath?.join() === warning.ownerPath?.join();
  if (kept.some(same)) return;
  const entry: DevError = { id: nextId++, kind: "warning", ...warning };
  const drop = kept.length >= MAX_WARNINGS ? kept[0] : undefined;
  errors = [...(drop ? errors.filter((e) => e !== drop) : errors), entry];
  notify();
}

let probeFrame: StackFrame | undefined;

async function symbolicateError(id: number, frames: readonly StackFrame[] | undefined, stack: string | undefined): Promise<void> {
  if (!symbolicator) return;
  try {
    const raw = frames?.length ? [...frames] : stack ? symbolicator.parse(stack) : [];
    if (raw.length === 0) return;
    // One frame of this file along: in an app, it maps under node_modules, which gives the
    // project root when the error's own stack has no framework frame (a timer's callback).
    const probe = (probeFrame ??= symbolicator.parse(new Error().stack ?? "")[0]);
    const result = await symbolicator.symbolicate(probe ? [...raw, probe] : raw);
    const mapped = relativeFrames(result.stack);
    if (probe) mapped.frames.pop();
    const codeFrame = result.codeFrame
      ? { fileName: mapped.root ? relativePath(result.codeFrame.fileName, mapped.root) : result.codeFrame.fileName, content: result.codeFrame.content.replace(ANSI, "") }
      : undefined;
    // Cleared or replaced meanwhile: nothing to update.
    if (!errors.some((e) => e.id === id)) return;
    errors = errors.map((e) => (e.id === id ? { ...e, frames: mapped.frames, codeFrame } : e));
    notify();
  } catch {
    // No Metro (a bundle loaded from the APK), or it failed: keep the raw stack.
  }
}

/**
 * Metro gives absolute paths. The project root is what precedes node_modules in a framework
 * frame's path; shown relative to it, the app's files read as src/App.tsx.
 */
function relativeFrames(frames: readonly StackFrame[]): { frames: StackFrame[]; root?: string } {
  const root = frames.map((f) => /^(.*?[/\\])node_modules[/\\]/.exec(f.file ?? "")?.[1]).find((r) => r !== undefined);
  return { root, frames: frames.map((f) => (root && f.file ? { ...f, file: relativePath(f.file, root) } : { ...f })) };
}

function relativePath(file: string, root: string): string {
  return file.startsWith(root) ? file.slice(root.length) : file;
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

const clearListeners = new Set<() => void>();

/** Runs `listener` when the errors are cleared (an edit was applied). */
export function onDevErrorsCleared(listener: () => void): () => void {
  clearListeners.add(listener);
  return () => clearListeners.delete(listener);
}

export function clearDevErrors(): void {
  for (const listener of clearListeners) listener();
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
