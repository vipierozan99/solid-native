import { observeCommits, type CommitStats } from "@solid-native/renderer";
import { App } from "./App";
import { MountChecks } from "./MountChecks";

/**
 * The registered component. Its props are the launch intent's string extras (MainActivity), e.g.
 * `adb shell am start -n com.solidexample/.MainActivity --es screen mounts`.
 */
export interface RootProps {
  /** `mounts` for the §9.2 checks; anything else shows the demo app. */
  screen?: string;
  /** Set by native when `log.tag.SolidMount` is DEBUG (MountLogger.kt). */
  logCommits?: boolean;
}

export function Root(props: RootProps) {
  if (props.logCommits) observeCommits(logCommit);
  return props.screen === "mounts" ? <MountChecks /> : <App />;
}

/** Same clock and format as MountLogger.kt's `schedule`/`mount` lines. */
function logCommit({ start, end, created, cloned }: CommitStats): void {
  console.log(`[SolidCommit] start=${start.toFixed(3)} end=${end.toFixed(3)} created=${created} cloned=${cloned}`);
}
