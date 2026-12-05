#!/usr/bin/env node
// The list benchmark against FlatList (docs/benchmark.md, "Lists against FlatList"): launches the
// `listbench` screen (src/ListBench.tsx's List in com.solidexample, FlatList in
// react-bench/index.js as com.solidexample.react) with N rows of different heights, then flings
// it down for a while and reads Android's frame stats and the threads' CPU time.
//
//   pnpm bench:list [--n 10000] [--seconds 10] [--apps solid,react] [--rounds 3] [--label list-emulator]
//
// Both apps must be installed as release builds (see scripts/boxes.mjs).
//
// mount: from the list's mount (1 s after the screen, past startup) to the first row's onLayout, as both screens log it.
// While flinging (`input swipe`, one every --every ms), per frame (scripts/frames.mjs): frame,
// ui; janky: gfxinfo's own count of frames that missed their deadline. CPU as a share of one core.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { adb, collect, cpu, cpuShare, device, launch, median, r1, sleep, spread, waitForLog } from "./frames.mjs";

const { values: args } = parseArgs({
  options: {
    n: { type: "string", default: "10000" },
    seconds: { type: "string", default: "10" },
    every: { type: "string", default: "700" },
    apps: { type: "string", default: "solid,react" },
    rounds: { type: "string", default: "3" },
    label: { type: "string" },
  },
});
const n = Number(args.n);
const seconds = Number(args.seconds);
const every = Number(args.every);
const rounds = Number(args.rounds);
const APPS = { solid: "com.solidexample", react: "com.solidexample.react" };
const apps = args.apps.split(",");

const [width, height] = adb("shell", "wm", "size").match(/(\d+)x(\d+)/).slice(1).map(Number);
/** A fast upward swipe down the middle of the screen: a fling that scrolls the list down. */
const fling = () => adb("shell", "input", "swipe", String(width / 2), String(Math.round(height * 0.8)), String(width / 2), String(Math.round(height * 0.25)), "60");

async function measure(app) {
  const pkg = APPS[app];
  launch(pkg, { screen: "listbench", scenario: n });
  const mount = Number((await waitForLog(/list mounted ms=([\d.]+)/, `${app}: the list`))[1]);
  // Let startup's work settle.
  await sleep(2000);
  const pid = adb("shell", "pidof", pkg).trim();
  adb("shell", "dumpsys", "gfxinfo", pkg, "reset");
  const cpu0 = cpu(pid);
  const t0 = Date.now();
  const frames = new Map();
  while (Date.now() - t0 < seconds * 1000) {
    const next = Date.now() + every;
    fling();
    collect(adb("shell", "dumpsys", "gfxinfo", pkg, "framestats"), frames);
    await sleep(Math.max(0, next - Date.now()));
  }
  const cpu1 = cpu(pid);
  const wall = (Date.now() - t0) / 1000;
  const gfx = adb("shell", "dumpsys", "gfxinfo", pkg);
  const total = Number(gfx.match(/Total frames rendered: (\d+)/)?.[1]);
  const janky = Number(gfx.match(/Janky frames: (\d+)/)?.[1]);
  const list = [...frames.values()];
  return {
    app,
    n,
    mount,
    frames: total,
    janky: r1((100 * janky) / total),
    frame: spread(list, "frame"),
    ui: spread(list, "ui"),
    cpu: cpuShare(cpu0, cpu1, wall),
  };
}

const line = (r) =>
  `${r.app.padEnd(5)} mount ${String(r.mount).padStart(6)} ms  frames ${String(r.frames).padStart(4)}  janky ${String(r.janky).padStart(4)}%  ` +
  `frame ${r.frame.p50}/${r.frame.p90}/${r.frame.p99}  ui ${r.ui.p50}/${r.ui.p90}/${r.ui.p99}  ` +
  `cpu ui ${r.cpu.ui}% js ${r.cpu.js}% render ${r.cpu.render}% all ${r.cpu.process}%`;

const results = [];
for (let round = 0; round < rounds; round++) {
  for (const app of apps) {
    const r = await measure(app);
    results.push(r);
    console.log(line(r));
  }
}
// The median over rounds of each figure, as in scripts/boxes.mjs.
const summary = apps.map((app) => {
  const rs = results.filter((r) => r.app === app);
  const m = (get) => r1(median(rs.map(get)));
  const p = (key) => ({ p50: m((r) => r[key].p50), p90: m((r) => r[key].p90), p99: m((r) => r[key].p99) });
  return {
    app,
    n,
    mount: m((r) => r.mount),
    frames: m((r) => r.frames),
    janky: m((r) => r.janky),
    frame: p("frame"),
    ui: p("ui"),
    cpu: Object.fromEntries(["ui", "js", "render", "process"].map((k) => [k, m((r) => r.cpu[k])])),
  };
});
if (rounds > 1) {
  console.log(`Median of ${rounds} rounds:`);
  for (const s of summary) console.log(line(s));
}

for (const app of apps) adb("shell", "am", "force-stop", APPS[app]);

if (args.label) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const file = join(root, "benchmarks", `${args.label}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ date: new Date().toISOString(), device: device(), seconds, every, rounds, summary, results }, null, 2) + "\n");
  console.log(`Wrote ${file}`);
}
