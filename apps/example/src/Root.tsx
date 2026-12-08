import { observeCommits, type CommitStats } from "@vipierozan99/solid-native-renderer";
import { Bench } from "./Bench";
import { JsiBench } from "./JsiBench";
import { UISpike } from "./UISpike";
import { LayoutBench } from "./LayoutBench";
import { StackDemo } from "./StackDemo";
import { TransitionsDemo } from "./TransitionsDemo";
import { SameFrame } from "./SameFrame";
import { RegistryLeak } from "./RegistryLeak";
import { BoxesBench } from "./BoxesBench";
import { ListBench } from "./ListBench";
import { DiagnosticsDemo } from "./DiagnosticsDemo";
import { FreezeBench } from "./FreezeBench";
import { SafeAreaProvider } from "@vipierozan99/solid-native-core";
import { findDemo, Playground } from "./Playground";

/**
 * The registered component. Its props are the launch intent's string extras (MainActivity), e.g.
 * `adb shell am start -n com.solidexample/.MainActivity --es screen mounts`.
 */
export interface RootProps {
  /** `bench` for the benchmark, `jsi` for JSI call costs, `ui` for the M3 spike, `frame` for the same-frame check, `leak` for the registry growth check, `boxes` for the animation benchmark (`scenario`: the box count), `listbench` for the list benchmark (`scenario`: the row count), `diagnostics` for a dev diagnostic's mistake (`scenario`: which), `freeze` for hidden screens' cost (`scenario`: how many), or a playground demo's id (Playground.tsx); anything else shows the playground menu. */
  screen?: string;
  /** With `screen: "bench"`, runs only the named scenario; with `"boxes"`, the box count. */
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
  // The measurements the scripts launch (scripts/bench.mjs, boxes.mjs, ...), bare: no menu
  // around them. They're in the playground's menu too.
  if (props.screen === "bench") return <Bench only={props.scenario} />;
  if (props.screen === "jsi") return <JsiBench />;
  if (props.screen === "ui") return <UISpike mode={props.scenario} />;
  if (props.screen === "layout") return <LayoutBench scenario={props.scenario} />;
  if (props.screen === "transitions" && props.scenario) return <TransitionsDemo scenario={props.scenario} />;
  if (props.screen === "stack" && props.scenario) return <StackDemo scenario={props.scenario} />;
  if (props.screen === "frame") return <SameFrame mode={props.scenario} />;
  if (props.screen === "leak") return <RegistryLeak mode={props.scenario} />;
  if (props.screen === "boxes") return <BoxesBench n={props.scenario} />;
  if (props.screen === "listbench") return <ListBench n={props.scenario} />;
  if (props.screen === "freeze") return <FreezeBench hidden={props.scenario} />;
  if (props.screen === "diagnostics") return <DiagnosticsDemo scenario={props.scenario} />;
  // A demo by its id (Playground.tsx), opened in the playground so Back leads to the menu; else the menu.
  return (
    <SafeAreaProvider>
      <Playground initial={findDemo(props.screen)} />
    </SafeAreaProvider>
  );
}

/** Same clock and format as MountLogger.kt's `schedule`/`mount` lines. */
function logCommit({ start, end, created, cloned }: CommitStats): void {
  console.log(`[SolidCommit] start=${start.toFixed(3)} end=${end.toFixed(3)} created=${created} cloned=${cloned}`);
}
