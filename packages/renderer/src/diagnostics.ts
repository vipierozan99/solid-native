import { DEV, getOwner, OBSERVE, type DiagnosticCode, type DiagnosticEvent, type DiagnosticSubject } from "solid-js";
import { onDevErrorsCleared, reportDevWarning } from "./dev-errors";

declare const __DEV__: boolean | undefined;

/**
 * Solid Native's diagnostic codes (docs/diagnostics.md): mistakes Solid can't see, because they
 * show up on the native side. Each has a section on that page.
 */
export type SolidNativeCode =
  | "SN_NO_OWNER"
  | "SN_NO_GESTURE_ROOT"
  | "SN_NO_SAFE_AREA_PROVIDER"
  | "SN_NO_KEYBOARD_PROVIDER"
  | "SN_TEXT_INPUT_FORMAT_ON_JS"
  | "SN_UNKNOWN_GESTURE_OPTION"
  | "SN_UNMATCHED_LINK"
  | "SN_INVALID_SVG_PROP"
  | "SN_INVALID_CANVAS_CHILD"
  | "SN_NO_NATIVE_VIEW"
  | "SN_STYLE_PROCESSOR_REPLACED"
  | "SN_INVALID_COLOR"
  | "SN_HANDLER_NOT_FUNCTION"
  | "SN_UNKNOWN_STYLE_KEY"
  | "SN_STYLE_FUNCTION"
  | "SN_PROP_EVERY_FRAME"
  | "SN_LIST_NOT_VIRTUALIZED"
  | "SN_SMALL_TOUCH_TARGET"
  | "SN_IMAGE_NO_SIZE";

export interface DevWarnOptions {
  /**
   * Warned once per code and key: a color's string, a gesture option's name. Default: once per
   * code.
   */
  key?: string;
  /** `info` is advisory: on `OBSERVE.diagnostics` and in the overlay, not on the console. Default `warn`. */
  severity?: "info" | "warn";
  /** What the warning is about, for its component path and location. Default: the current owner. */
  subject?: DiagnosticSubject | null;
  data?: Record<string, unknown>;
}

const DOCS = "https://vipierozan99.github.io/solid-native/guide/diagnostics/";

/** The page section for a code: its heading's slug. */
export function diagnosticUrl(code: SolidNativeCode): string {
  return `${DOCS}#${code.toLowerCase()}`;
}

const dev = typeof __DEV__ !== "undefined" && __DEV__;
const warned = new Set<string>();
/** What a warning is about when there's no current owner: the node whose props are being written (host.ts). */
let fallbackSubject: DiagnosticSubject | null = null;

/** @internal The host, while it writes a node's props: their warnings point at the node's owner. Returns the previous one. */
export function setFallbackSubject(subject: DiagnosticSubject | null): DiagnosticSubject | null {
  const previous = fallbackSubject;
  fallbackSubject = subject;
  return previous;
}
const linked = new Set<string>();

/**
 * Dev only: reports a mistake as a diagnostic, beside Solid's own (docs/diagnostics.md). It goes
 * on `OBSERVE.diagnostics` (the dev overlay, tests, tools) and, unless advisory, to the console
 * as Solid prints its own: the message, the component path, the source location, and, the first
 * time for a code, a link to its docs.
 */
export function devWarn(code: SolidNativeCode, message: string, options: DevWarnOptions = {}): DiagnosticEvent | undefined {
  if (!dev) return undefined;
  const once = options.key === undefined ? code : `${code}\0${options.key}`;
  if (warned.has(once)) return undefined;
  warned.add(once);
  const severity = options.severity ?? "warn";
  const event = { code: code as unknown as DiagnosticCode, kind: "render" as const, severity, message: `[${code}] ${message}`, data: options.data };
  const subject = options.subject === undefined ? (getOwner() ?? fallbackSubject) : options.subject;
  // OBSERVE is there in every dev build; the fallback is the event as it would be, unlocated.
  const entry = OBSERVE ? OBSERVE.diagnostics.emit(event, subject) : { sequence: 0, ...event };
  if (severity !== "info") console.warn(consoleText(entry, code));
  return entry;
}

function consoleText(entry: DiagnosticEvent, code: SolidNativeCode): string {
  let text = entry.message;
  if (entry.ownerPath) text += `\n  in ${entry.ownerPath.join(" › ")}`;
  if (entry.loc) text += `\n  at ${entry.loc}`;
  if (!linked.has(code)) {
    linked.add(code);
    text += `\n[${code}] what it means and how to fix it: ${diagnosticUrl(code)}`;
  }
  return text;
}

/**
 * Whether `value` is a handler to call. Dev warns about one that holds something else (null,
 * `undefined` and `false` mean "no handler"): `onPress={save()}` passes what `save` returns.
 * `subject` locates the warning when it's called from an event, which has no owner.
 */
export function isHandler(name: string, value: unknown, subject?: DiagnosticSubject | null): value is (...args: never[]) => unknown {
  if (typeof value === "function") return true;
  if (dev && value != null && value !== false) {
    devWarn(
      "SN_HANDLER_NOT_FUNCTION",
      `${name} got ${describe(value)}, not a function, so nothing is called. Pass the function (${name}={save}), not what calling it returns (${name}={save()}).`,
      { key: `${name}:${typeof value}`, subject },
    );
  }
  return false;
}

function describe(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  if (value instanceof Promise) return "a Promise";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "object") return "an object";
  return String(value);
}

/** @internal Tests: warn again for what was warned. */
export function resetDevWarnings(): void {
  warned.clear();
  linked.clear();
}

/**
 * @internal The renderer's dev setup calls it. Dev: Solid's diagnostics and ours go to the dev overlay as warnings. Errors don't: Solid
 * throws them, and they reach the overlay as errors. An applied edit clears the warnings and
 * lets ours warn again, as the code that warned runs again.
 */
export function installDiagnosticsOverlay(): () => void {
  if (!OBSERVE) return () => {};
  const stopClear = onDevErrorsCleared(resetDevWarnings);
  const stop = OBSERVE.diagnostics.subscribe((event) => {
    if (event.severity === "error") return;
    const code = String(event.code);
    reportDevWarning({
      code,
      message: event.message.replace(`[${code}] `, ""),
      ownerPath: event.ownerPath,
      loc: event.loc,
      url: code.startsWith("SN_") ? diagnosticUrl(code as SolidNativeCode) : DEV?.guideUrl(event.code),
      advisory: event.severity === "info",
    });
  });
  return () => {
    stop();
    stopClear();
  };
}
