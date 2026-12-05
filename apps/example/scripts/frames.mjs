// What scripts/boxes.mjs and list.mjs measure, from Android's own counters: frame timings
// (dumpsys gfxinfo framestats) and the threads' CPU time (/proc).
import { execFileSync } from "node:child_process";

export const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 64 << 20 });
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const pct = (xs, p) => {
  if (xs.length === 0) return NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
export const median = (xs) => pct(xs, 50);
export const ms = (ns) => ns / 1e6;
export const r1 = (x) => Math.round(x * 10) / 10;

/** utime + stime, in clock ticks (100/s), of the process and of its main (ui), JS and render threads. */
export function cpu(pid) {
  const ticks = (stat) => {
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return Number(fields[11]) + Number(fields[12]);
  };
  const out = adb("shell", `cat /proc/${pid}/stat; for t in /proc/${pid}/task/*; do echo "$(cat $t/comm)|$(cat $t/stat)"; done 2>/dev/null`);
  const [processLine, ...threads] = out.trim().split("\n");
  const byName = {};
  for (const line of threads) {
    const [name, stat] = [line.slice(0, line.indexOf("|")), line.slice(line.indexOf("|") + 1)];
    const isMain = stat.startsWith(`${pid} (`);
    const key = isMain ? "ui" : /js/.test(name) ? "js" : name === "RenderThread" ? "render" : null;
    if (key) byName[key] = (byName[key] ?? 0) + ticks(stat);
  }
  return { process: ticks(processLine), ...byName };
}

/** Each thread's CPU between two `cpu()` readings `seconds` apart, as % of one core (ticks/s). */
export const cpuShare = (cpu0, cpu1, seconds) =>
  Object.fromEntries(["ui", "js", "render", "process"].map((k) => [k, r1(((cpu1[k] ?? 0) - (cpu0[k] ?? 0)) / seconds)]));

/**
 * Adds framestats' frames (by IntendedVsync) to `frames`, ms:
 *   frame  IntendedVsync → FrameCompleted: the whole frame, GPU included.
 *   anim   AnimationStart → PerformTraversalsStart: Choreographer's animation callbacks.
 *   ui     IntendedVsync → SyncQueued: the main thread's part of the frame.
 */
export function collect(out, frames) {
  const lines = out.split("\n");
  const start = lines.findIndex((l) => l.startsWith("---PROFILEDATA---"));
  if (start < 0) return;
  const header = lines[start + 1].split(",");
  const col = (name) => header.indexOf(name);
  const [flags, vsync, anim, traversals, syncQueued, done] = [
    "Flags",
    "IntendedVsync",
    "AnimationStart",
    "PerformTraversalsStart",
    "SyncQueued",
    "FrameCompleted",
  ].map(col);
  for (let i = start + 2; i < lines.length && !lines[i].startsWith("---"); i++) {
    const f = lines[i].split(",").map(Number);
    if (f.length < header.length - 1 || f[flags] !== 0) continue;
    frames.set(f[vsync], {
      vsync: f[vsync],
      frame: ms(f[done] - f[vsync]),
      anim: ms(f[traversals] - f[anim]),
      ui: ms(f[syncQueued] - f[vsync]),
    });
  }
}

/** p50/p90/p99 of one of collect()'s figures. */
export const spread = (frames, key) => {
  const xs = frames.map((f) => f[key]);
  return { p50: r1(pct(xs, 50)), p90: r1(pct(xs, 90)), p99: r1(pct(xs, 99)) };
};

/** Starts `pkg`'s MainActivity with string extras, after stopping it and clearing logcat. */
export function launch(pkg, extras) {
  adb("shell", "am", "force-stop", pkg);
  adb("logcat", "-c");
  adb("shell", "am", "start", "-n", `${pkg}/com.solidexample.MainActivity`, ...Object.entries(extras).flatMap(([k, v]) => ["--es", k, String(v)]));
}

/** Waits for a JS log line matching `pattern` and returns its match. */
export async function waitForLog(pattern, what, timeout = 30000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const match = adb("logcat", "-d", "-s", "ReactNativeJS:I").match(pattern);
    if (match) return match;
    if (Date.now() > deadline) throw new Error(`${what} didn't start`);
    await sleep(300);
  }
}

export const device = () => ({
  model: adb("shell", "getprop", "ro.product.model").trim(),
  android: adb("shell", "getprop", "ro.build.version.release").trim(),
});
