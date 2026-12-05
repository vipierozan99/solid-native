#!/usr/bin/env node
// Layout-transition spike (docs/layout-animations-research.md): frame stats for the `layout`
// screen's `boxes:<n>[:off]` scenario: n boxes whose size toggles every second, so every box
// moves, with 800 ms layout transitions by the spike's MountingOverrideDelegate (solid,
// src/LayoutSpike.tsx + SolidLayoutSpike.cpp) or Reanimated's LinearTransition (react,
// react-bench/index.js), and the same screen with no transitions (`off`).
//
//   node scripts/layout-spike.mjs [--counts 50,200,800] [--seconds 8] [--apps solid,react] [--modes on,off]
//
// Release builds of both apps must be installed (gradlew installRelease, and -PreactBench).
// Figures as in scripts/boxes.mjs.
import { parseArgs } from "node:util";
import { adb, collect, cpu, cpuShare, launch, r1, sleep, spread, waitForLog } from "./frames.mjs";

const { values: args } = parseArgs({
  options: {
    counts: { type: "string", default: "50,200,800" },
    seconds: { type: "string", default: "8" },
    apps: { type: "string", default: "solid,react" },
    modes: { type: "string", default: "on,off" },
  },
});
const seconds = Number(args.seconds);
const APPS = { solid: "com.solidexample", react: "com.solidexample.react" };

async function measure(app, n, off) {
  const pkg = APPS[app];
  const scenario = `boxes:${n}${off ? ":off" : ""}`;
  launch(pkg, { screen: "layout", scenario });
  await waitForLog(new RegExp(`\\[LayoutSpike\\] boxes n=${n} off=${off}`), `${app}: ${scenario}`);
  await sleep(2500);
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
  let stats = "";
  if (app === "solid") {
    const match = await waitForLog(/\[LayoutSpike\] stats=(.*)/, "stats", 8000).catch(() => null);
    if (match) {
      const s = JSON.parse(match[1]);
      const f = (x) => `${x.count}×${r1(x.avgUs)}µs (max ${r1(x.maxUs)})`;
      stats = `  tick ${f(s.ticks)}  framePull ${f(s.framePulls)}  commitPull ${f(s.commitPulls)}  started ${s.started} retargeted ${s.retargeted} frameUpdates ${s.frameUpdates}`;
    }
  }
  const list = [...frames.values()].sort((a, b) => a.vsync - b.vsync);
  const span = (list[list.length - 1].vsync - list[0].vsync) / 1e6;
  const vsyncs = Math.round(span / (1000 / 60)) + 1;
  const r = {
    fps: r1((list.length / span) * 1000),
    dropped: r1((100 * (vsyncs - list.length)) / vsyncs),
    frame: spread(list, "frame"),
    anim: spread(list, "anim"),
    ui: spread(list, "ui"),
    cpu: cpuShare(cpu0, cpu1, wall),
  };
  console.log(
    `${app.padEnd(5)} ${(off ? "off" : "on").padEnd(3)} n=${String(n).padStart(4)}  fps ${String(r.fps).padStart(4)}  dropped ${String(r.dropped).padStart(4)}%  ` +
      `frame ${r.frame.p50}/${r.frame.p90}/${r.frame.p99}  anim ${r.anim.p50}/${r.anim.p90}  ui ${r.ui.p50}/${r.ui.p90}  ` +
      `cpu ui ${r.cpu.ui}% js ${r.cpu.js}% all ${r.cpu.process}%` +
      stats,
  );
}

for (const n of args.counts.split(",").map(Number)) {
  for (const app of args.apps.split(",")) {
    for (const mode of args.modes.split(",")) {
      await measure(app, n, mode === "off");
    }
  }
}
for (const pkg of Object.values(APPS)) adb("shell", "am", "force-stop", pkg);
