import { clearDevErrors, reportDevError } from "./dev-errors";

/**
 * Stands in for react-native/Libraries/LogBox/LogBox.js (Metro redirect in the app's
 * metro.config.js). The real module imports React at load time; its UI is a React surface.
 *
 * RN calls it only in dev. Exceptions (uncaught errors, and Metro's compile errors, which the
 * HMR client throws) go to the dev overlay's store (./dev-errors.ts). `clearAllLogs`, which
 * the HMR client calls when it applies an edit, clears it. Console logs aren't collected: they
 * go to Metro's terminal and logcat as before.
 */
const noop = () => {};

interface ExceptionData {
  message: string;
  stack?: { methodName?: string; file?: string | null; lineNumber?: number | null; column?: number | null }[];
  isFatal?: boolean;
}

// Metro's compile errors, as the HMR client throws them (RN prefixes "Error: ").
const COMPILE = /^(?:Error: )?((?:TransformError|UnableToResolveError|NotFoundError|SyntaxError)\b[\s\S]*)$/;

function addException(data: ExceptionData): void {
  const compile = COMPILE.exec(data.message);
  if (compile) {
    // Its stack is the HMR client's, not the code's: leave it out.
    reportDevError({ kind: "compile", message: compile[1]! });
    return;
  }
  const stack = data.stack
    ?.map((f) => `${f.methodName ?? "?"} (${f.file ?? "?"}:${f.lineNumber ?? "?"}:${f.column ?? "?"})`)
    .join("\n");
  reportDevError({ kind: "runtime", message: data.message, stack });
}

export default {
  install: noop,
  uninstall: noop,
  isInstalled: () => false,
  ignoreLogs: noop,
  ignoreAllLogs: noop,
  clearAllLogs: clearDevErrors,
  addLog: noop,
  addConsoleLog: noop,
  addException,
};
