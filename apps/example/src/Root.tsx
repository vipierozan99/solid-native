import { observeCommits, type CommitStats } from "@solid-native/renderer";
import { App } from "./App";
import { Bench } from "./Bench";
import { JsiBench } from "./JsiBench";
import { UISpike } from "./UISpike";
import { MountChecks } from "./MountChecks";
import { SameFrame } from "./SameFrame";
import { AnimatedDemo } from "./AnimatedDemo";
import { RegistryLeak } from "./RegistryLeak";
import { GesturesDemo } from "./GesturesDemo";
import { SwipeDemo } from "./SwipeDemo";

/**
 * The registered component. Its props are the launch intent's string extras (MainActivity), e.g.
 * `adb shell am start -n com.solidexample/.MainActivity --es screen mounts`.
 */
export interface RootProps {
  /** `mounts` for the §9.2 checks, `bench` for the benchmark, `jsi` for JSI call costs, `ui` for the M3 spike, `frame` for the same-frame check, `animated` for @solid-native/animated, `leak` for its registry growth, `gestures` for its UI-thread events, `swipe` for swipe rows; anything else shows the demo app. */
  screen?: string;
  /** With `screen: "bench"`, runs only the named scenario. */
  scenario?: string;
  /** Set by native when `log.tag.SolidMount` is DEBUG (MountLogger.kt). */
  logCommits?: boolean;
}

export function Root(props: RootProps) {
  if (props.logCommits) {
    // Startup timing for scripts/bench.mjs; Metro's prelude sets it on the performance.now() clock.
    console.log(`[SolidBench] bundleStart=${(globalThis as { __BUNDLE_START_TIME__?: number }).__BUNDLE_START_TIME__?.toFixed(3)}`);
    observeCommits(logCommit);
  }
  if (props.screen === "bench") return <Bench only={props.scenario} />;
  if (props.screen === "jsi") return <JsiBench />;
  if (props.screen === "ui") return <UISpike mode={props.scenario} />;
  if (props.screen === "frame") return <SameFrame mode={props.scenario} />;
  if (props.screen === "animated") return <AnimatedDemo />;
  if (props.screen === "leak") return <RegistryLeak mode={props.scenario} />;
  if (props.screen === "gestures") return <GesturesDemo />;
  if (props.screen === "swipe") return <SwipeDemo />;
  return props.screen === "mounts" ? <MountChecks /> : <App />;
}

/** Same clock and format as MountLogger.kt's `schedule`/`mount` lines. */
function logCommit({ start, end, created, cloned }: CommitStats): void {
  console.log(`[SolidCommit] start=${start.toFixed(3)} end=${end.toFixed(3)} created=${created} cloned=${cloned}`);
}
