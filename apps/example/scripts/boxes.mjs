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
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { adb, collect, cpu, cpuShare, device, launch, median, r1, sleep, spread, waitForLog } from "./frames.mjs";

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

async function measure(app, n) {
  const pkg = APPS[app];
  launch(pkg, { screen: "boxes", scenario: n });
  await waitForLog(new RegExp(`boxes n=${n}\\b`), `${app}: the boxes screen`);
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
  const span = (list[list.length - 1].vsync - list[0].vsync) / 1e6;
  const vsyncs = Math.round(span / (1000 / 60)) + 1;
  return {
    app,
    n,
    frames: list.length,
    fps: r1((list.length / span) * 1000),
    dropped: r1((100 * (vsyncs - list.length)) / vsyncs),
    frame: spread(list, "frame"),
    anim: spread(list, "anim"),
    ui: spread(list, "ui"),
    cpu: cpuShare(cpu0, cpu1, wall),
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
  writeFileSync(file, JSON.stringify({ date: new Date().toISOString(), device: device(), seconds, rounds, summary, results }, null, 2) + "\n");
  console.log(`Wrote ${file}`);
}
