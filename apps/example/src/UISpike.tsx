import { createSignal, onCleanup } from "solid-js";
import { scheduleOnUI } from "react-native-worklets";
import { Text, View } from "@vipierozan99/solid-native-core";
import type { HostNode } from "@vipierozan99/solid-native-renderer";

/**
 * M3 spike (docs/animated.md, "How it works" and "Same frame"): a box whose translateX or width is driven from the UI
 * thread by SolidUISpike.cpp, while JS recolors the same box every 400 ms (each a commit that
 * clones it) and, for 3 s, blocks the JS thread. Logs `[UISpike]` lines for the script that
 * reads screenshots.
 */
declare function requestAnimationFrame(callback: (timestamp: number) => void): number;

interface Updater {
  push(value: number): void;
  readonly pushes: number;
}

/**
 * Modes: `transform` / `width` run the per-frame callback in C++ (SolidUISpike.cpp);
 * `worklet` / `worklet-width` compute the value in a worklet on the UI runtime instead, which
 * hands it to C++ through an `Updater` host object.
 */
export function UISpike(props: { mode?: string }) {
  const worklet = props.mode?.startsWith("worklet") ?? false;
  const mode = props.mode?.endsWith("width") ? "width" : "transform";
  const [blue, setBlue] = createSignal(false);
  let box!: HostNode;
  const spike = (globalThis as { nativeModuleProxy?: Record<string, any> }).nativeModuleProxy?.SolidUISpike;
  const log = (message: string) => console.log(`[UISpike] ${message} t=${performance.now().toFixed(1)}`);

  let id = -1;
  const timers = [
    setTimeout(() => {
      if (worklet) {
        const updater: Updater = spike.createUpdater(box.shadow, mode);
        log(`start worklet mode=${mode}`);
        scheduleOnUI(() => {
          "worklet";
          let first = -1;
          const frame = (t: number) => {
            if (first < 0) first = t;
            // Same wave as the C++ callback: 100..300 dp, one cycle every 2 s.
            updater.push(200 + 100 * Math.sin((2 * Math.PI * t) / 2000));
            if (t - first < 11_500) requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
        setTimeout(() => log(`pushes=${updater.pushes}`), 11_000);
      } else {
        id = spike?.start(box.shadow, mode) ?? -1;
        log(`start mode=${mode} id=${id}`);
      }
    }, 500),
    setTimeout(() => {
      log("block start");
      const end = performance.now() + 3000;
      while (performance.now() < end) {
        // Busy: no JS runs, so only the UI thread can move the box.
      }
      log("block end");
    }, 4000),
    setTimeout(() => {
      clearInterval(recolor);
      log("recolor end");
    }, 10_000),
    setTimeout(() => {
      spike?.stop(id);
      log("stopped");
    }, 12_000),
  ];
  const recolor = setInterval(() => {
    setBlue(!blue());
    log(`recolor ${blue() ? "blue" : "red"}`);
  }, 400);
  onCleanup(() => {
    timers.forEach(clearTimeout);
    clearInterval(recolor);
    spike?.stop(id);
  });

  return (
    <View style={{ flex: 1, paddingTop: 200, backgroundColor: "white" }}>
      <Text style={{ fontSize: 14, color: "#666", paddingLeft: 8 }}>
        UI-thread spike: {worklet ? "worklet " : ""}
        {mode}
      </Text>
      <View style={{ height: 120, justifyContent: "center" }}>
        <View
          testID="box"
          ref={(node: HostNode) => (box = node)}
          style={{ width: 80, height: 80, backgroundColor: blue() ? "#0000ff" : "#ff0000" }}
        />
      </View>
    </View>
  );
}
