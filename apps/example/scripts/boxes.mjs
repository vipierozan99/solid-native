#!/usr/bin/env node
// The animation benchmark against Reanimated (docs/benchmark.md, "Animations against
// Reanimated"): launches the `boxes` screen (src/BoxesBench.tsx in com.solidexample, the
// Reanimated version in react-bench/index.js as com.solidexample.react) with N boxes, each
// animated from the UI thread, and reads Android's own frame stats and the threads' CPU time.
//
//   pnpm bench:boxes [--counts 50,200,800] [--seconds 8] [--apps solid,react] [--rounds 1] [--label boxes-emulator]
//
// Both apps must be installed as release builds: `pnpm bench --build` and `pnpm bench --build
// --react` (or gradlew installRelease, with -PreactBench for the React one).
//
// Per frame (dumpsys gfxinfo framestats, polled every second; it keeps the last 120 frames):
//   frame      IntendedVsync → FrameCompleted: the whole frame, GPU included.
//   anim       AnimationStart → PerformTraversalsStart: Choreographer's animation callbacks, where
//              both libraries step their animations and apply the props.
//   ui         IntendedVsync → SyncQueued: the main thread's part of the frame.
// dropped: the vsyncs in the window that produced no frame.
// With --rounds, it also prints and saves the median of each figure over the rounds: the
// emulator shares the host's CPU, and a busy host slows a whole round.
// CPU: the main (UI), JS and render threads' and the whole process's CPU time over the window, as
// a share of one core.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    counts: { type: "string", default: "50,100,200,400,800,1600" },
    seconds: { type: "string", default: "8" },
    apps: { type: "string", default: "solid,react" },
    rounds: { type: "string", default: "1" },
    label: { type: "string" },
  },
});
const counts = args.counts.split(",").map(Number);
const seconds = Number(args.seconds);
const rounds = Number(args.rounds);
const APPS = { solid: "com.solidexample", react: "com.solidexample.react" };
const apps = args.apps.split(",");

const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 64 << 20 });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pct = (xs, p) => {
  if (xs.length === 0) return NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
const ms = (ns) => ns / 1e6;
const r1 = (x) => Math.round(x * 10) / 10;

/** utime + stime, in clock ticks (100/s), of the process and of its threads by name. */
function cpu(pid) {
  const ticks = (stat) => {
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return Number(fields[11]) + Number(fields[12]);
  };
  const out = adb("shell", `cat /proc/${pid}/stat; for t in /proc/${pid}/task/*; do echo "$(cat $t/comm)|$(cat $t/stat)"; done`);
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

/** Adds framestats' frames (by IntendedVsync) to `frames`. */
function collect(out, frames) {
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
    frames.set(f[vsync], { vsync: f[vsync], frame: f[done] - f[vsync], anim: f[traversals] - f[anim], ui: f[syncQueued] - f[vsync] });
  }
}

async function measure(app, n) {
  const pkg = APPS[app];
  adb("shell", "am", "force-stop", pkg);
  adb("logcat", "-c");
  adb("shell", "am", "start", "-n", `${pkg}/com.solidexample.MainActivity`, "--es", "screen", "boxes", "--es", "scenario", String(n));
  const deadline = Date.now() + 30000;
  while (!adb("logcat", "-d", "-s", "ReactNativeJS:I").includes(`boxes n=${n}`)) {
    if (Date.now() > deadline) throw new Error(`${app}: the boxes screen didn't start`);
    await sleep(300);
  }
  // Warm up: first frames, JIT, the animations' first steps.
  await sleep(3000);
  const pid = adb("shell", "pidof", pkg).trim();
  adb("shell", "dumpsys", "gfxinfo", pkg, "reset");
  const cpu0 = cpu(pid);
  const t0 = Date.now();
  const frames = new Map();
  while (Date.now() - t0 < seconds * 1000) {
    await sleep(1000);
    collect(adb("shell", "dumpsys", "gfxinfo", pkg, "framestats"), frames);
  }
  const cpu1 = cpu(pid);
  const wall = (Date.now() - t0) / 1000;
  const list = [...frames.values()].sort((a, b) => a.vsync - b.vsync);
  const span = ms(list[list.length - 1].vsync - list[0].vsync);
  const vsyncs = Math.round(span / (1000 / 60)) + 1;
  const share = (key) => r1(((cpu1[key] ?? 0) - (cpu0[key] ?? 0)) / wall); // ticks/s = % of a core
  const series = (key) => list.map((f) => ms(f[key]));
  return {
    app,
    n,
    frames: list.length,
    fps: r1((list.length / span) * 1000),
    dropped: r1((100 * (vsyncs - list.length)) / vsyncs),
    frame: { p50: r1(pct(series("frame"), 50)), p90: r1(pct(series("frame"), 90)), p99: r1(pct(series("frame"), 99)) },
    anim: { p50: r1(pct(series("anim"), 50)), p90: r1(pct(series("anim"), 90)), p99: r1(pct(series("anim"), 99)) },
    ui: { p50: r1(pct(series("ui"), 50)), p90: r1(pct(series("ui"), 90)), p99: r1(pct(series("ui"), 99)) },
    cpu: { ui: share("ui"), js: share("js"), render: share("render"), process: share("process") },
  };
}

const results = [];
for (let round = 0; round < rounds; round++) {
  for (const n of counts) {
    for (const app of apps) {
      const r = await measure(app, n);
      results.push(r);
      console.log(
        `${app.padEnd(5)} n=${String(n).padStart(4)}  fps ${String(r.fps).padStart(4)}  dropped ${String(r.dropped).padStart(4)}%  ` +
          `frame ${r.frame.p50}/${r.frame.p90}/${r.frame.p99}  anim ${r.anim.p50}/${r.anim.p90}/${r.anim.p99}  ` +
          `ui ${r.ui.p50}/${r.ui.p90}  cpu ui ${r.cpu.ui}% js ${r.cpu.js}% render ${r.cpu.render}% all ${r.cpu.process}%`,
      );
    }
  }
}
// Per app and N, the median over rounds of each figure: one round slowed by the host (the
// emulator shares its CPU) doesn't move it.
const median = (xs) => pct(xs, 50);
const summary = [];
for (const n of counts) {
  for (const app of apps) {
    const rs = results.filter((r) => r.app === app && r.n === n);
    const m = (get) => r1(median(rs.map(get)));
    summary.push({
      app,
      n,
      fps: m((r) => r.fps),
      dropped: m((r) => r.dropped),
      anim: { p50: m((r) => r.anim.p50), p90: m((r) => r.anim.p90) },
      ui: { p50: m((r) => r.ui.p50) },
      frame: { p50: m((r) => r.frame.p50) },
      cpu: { ui: m((r) => r.cpu.ui), process: m((r) => r.cpu.process) },
    });
  }
}
if (rounds > 1) {
  console.log(`Median of ${rounds} rounds:`);
  for (const s of summary) {
    console.log(
      `${s.app.padEnd(5)} n=${String(s.n).padStart(4)}  fps ${String(s.fps).padStart(4)}  dropped ${String(s.dropped).padStart(4)}%  ` +
        `anim ${s.anim.p50}/${s.anim.p90}  ui ${s.ui.p50}  frame ${s.frame.p50}  cpu ui ${s.cpu.ui}% all ${s.cpu.process}%`,
    );
  }
}

adb("shell", "am", "force-stop", APPS.solid);
adb("shell", "am", "force-stop", APPS.react);

if (args.label) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const file = join(root, "benchmarks", `${args.label}.json`);
  mkdirSync(dirname(file), { recursive: true });
  const device = {
    model: adb("shell", "getprop", "ro.product.model").trim(),
    android: adb("shell", "getprop", "ro.build.version.release").trim(),
  };
  writeFileSync(file, JSON.stringify({ date: new Date().toISOString(), device, seconds, rounds, summary, results }, null, 2) + "\n");
  console.log(`Wrote ${file}`);
}
