// Runs the benchmark (docs/benchmark.md) on the connected device or emulator and writes a summary.
//
//   pnpm bench [--build] [--react] [--label m1-emulator] [--startup 10] [--scenario name]
//
// --build    builds and installs the release APK first (needs JAVA_HOME pointing at JDK 17+).
// --react    measures the React version of the bench (react-bench/index.js), installed as
//            com.solidexample.react; startup isn't timed.
// --label    results go to benchmarks/<label>.json (default: m1-<device model>).
// --startup  cold launches of the Basics demo to time (default 10; 0 skips).
// --scenario runs one benchmark scenario (see apps/example/src/Bench.tsx).
//
// Fabric's layout and diff durations come from its own telemetry, at whole-ms resolution.
// All other timestamps come from the device's monotonic clock: JS `performance.now()` and native
// `System.nanoTime()` (MountLogger.kt) share it, so JS and native events compare directly.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoDir = join(appDir, "../..");
const { values: args } = parseArgs({
  options: {
    build: { type: "boolean", default: false },
    react: { type: "boolean", default: false },
    label: { type: "string" },
    startup: { type: "string", default: "10" },
    scenario: { type: "string" },
  },
});

const PACKAGE = args.react ? "com.solidexample.react" : "com.solidexample";
const ACTIVITY = `${PACKAGE}/com.solidexample.MainActivity`;
if (args.react) args.startup = "0";

const adb = (...argv) => execFileSync("adb", argv, { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (args.build) {
  console.log("Building and installing the release APK…");
  // Only the device's ABI: all four compile every C++ library four times.
  const abi = adb("shell", "getprop", "ro.product.cpu.abi");
  const gradleArgs = [
    "-q",
    "installRelease",
    `-PreactNativeArchitectures=${abi}`,
    ...(args.react ? ["-PreactBench"] : []),
  ];
  execFileSync("./gradlew", gradleArgs, { cwd: join(appDir, "android"), stdio: "inherit" });
}

const debuggable = adb("shell", "dumpsys", "package", PACKAGE).includes("DEBUGGABLE");
if (debuggable) console.warn("Warning: the installed app is a debug build; run with --build for release numbers.");

adb("shell", "setprop", "log.tag.SolidMount", "DEBUG");

const startup = [];
for (let i = 0; i < Number(args.startup); i++) {
  // The Basics demo: the screen M1's startup baseline launched (before the playground menu).
  const lines = await launch(["--es", "screen", "basics"], (line) => /\bmount start=/.test(line), 20_000);
  await sleep(1500);
  const process = num(lines.find((l) => l.includes("installed process="))?.match(/process=([\d.]+)/));
  const bundle = num(lines.find((l) => l.includes("bundleStart="))?.match(/bundleStart=([\d.]+)/));
  const commit = num(lines.find((l) => l.includes("[SolidCommit]"))?.match(/end=([\d.]+)/));
  const mount = lines.map(parseMount).find((m) => m && m.start >= commit);
  if ([process, bundle, commit].some(Number.isNaN) || !mount) {
    console.warn(`Startup run ${i + 1}: incomplete logs, skipped.`);
    continue;
  }
  startup.push({
    "process→bundle": bundle - process,
    "bundle→commit": commit - bundle,
    "commit→mounted": mount.end - commit,
    total: mount.end - process,
  });
  console.log(`Startup ${i + 1}/${args.startup}: ${(mount.end - process).toFixed(1)} ms`);
}

console.log("Running scenarios…");
const extras = ["--es", "screen", "bench", ...(args.scenario ? ["--es", "scenario", args.scenario] : [])];
const lines = await launch(extras, (line) => line.includes("[SolidBench] done"), 10 * 60_000);
const samples = lines.map(parseSample).filter(Boolean);
const schedules = lines.map((l) => num(l.match(/\bschedule t=([\d.]+)/))).filter((t) => !Number.isNaN(t));
const mounts = lines.map(parseMount).filter(Boolean);
// Fabric's telemetry line has no timestamp; it follows its commit's `schedule` line.
const fabric = [];
let lastSchedule = NaN;
for (const line of lines) {
  const t = num(line.match(/\bschedule t=([\d.]+)/));
  if (!Number.isNaN(t)) lastSchedule = t;
  const m = line.match(/\bfabric layout=(\d+) diff=(\d+) affected=(\d+)/);
  if (m) fabric.push({ t: lastSchedule, layout: Number(m[1]), diff: Number(m[2]), affected: Number(m[3]) });
}

const byScenario = new Map();
for (const s of samples) {
  const inStep = (t) => t >= s.t0 && t < s.until;
  const stepMounts = mounts.filter((m) => inStep(m.start));
  const stepFabric = fabric.filter((f) => inStep(f.t));
  const stepSchedules = schedules.filter(inStep);
  const row = { commits: s.commits, created: s.created, cloned: s.cloned, schedules: stepSchedules.length, mounts: stepMounts.length };
  // Renderer-neutral: from the write until native schedules the (last) mount, and until the
  // last mount is done. Works without a commit hook, so it's what compares Solid with React.
  if (stepSchedules.length) row["to scheduled"] = Math.max(...stepSchedules) - s.t0;
  if (stepMounts.length) {
    row.mount = stepMounts.reduce((n, m) => n + m.end - m.start, 0);
    row.total = Math.max(...stepMounts.map((m) => m.end)) - s.t0;
  }
  if (stepFabric.length) {
    Object.assign(row, {
      layout: stepFabric.reduce((n, f) => n + f.layout, 0),
      diff: stepFabric.reduce((n, f) => n + f.diff, 0),
      "layout nodes": stepFabric.reduce((n, f) => n + f.affected, 0),
    });
  }
  if (s.commits > 0) {
    const mount = stepMounts.find((m) => m.start >= s.end);
    Object.assign(row, {
      flush: s.start - s.t0,
      build: s.built - s.start,
      "fabric commit": s.end - s.built,
      js: s.end - s.t0,
      ...(mount && { "mount wait": mount.start - s.end }),
    });
  }
  if (!byScenario.has(s.scenario)) byScenario.set(s.scenario, []);
  byScenario.get(s.scenario).push(row);
}

const TIMES = ["flush", "build", "fabric commit", "layout", "diff", "js", "to scheduled", "mount wait", "mount", "total"];
const COUNTS = ["commits", "schedules", "mounts", "created", "cloned"];
// Varies with the list's length during a scenario, so it's summarized like a time.
const SIZES = ["layout nodes"];
const scenarios = {};
for (const [name, rows] of byScenario) {
  scenarios[name] = { runs: rows.length };
  for (const key of COUNTS) {
    const values = rows.map((r) => r[key]).filter((v) => v !== undefined);
    if (values.length) scenarios[name][key] = range(values);
  }
  for (const key of [...TIMES, ...SIZES]) {
    const values = rows.map((r) => r[key]).filter((v) => v !== undefined);
    if (values.length) scenarios[name][key] = stats(values);
  }
}

const label = args.label ?? `${args.react ? "react" : "m1"}-${adb("shell", "getprop", "ro.product.model").replace(/\W+/g, "-").toLowerCase()}`;
const result = {
  label,
  renderer: args.react ? "react" : "solid-native",
  date: new Date().toISOString(),
  commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoDir, encoding: "utf8" }).trim(),
  build: debuggable ? "debug" : "release",
  device: {
    model: adb("shell", "getprop", "ro.product.model"),
    android: adb("shell", "getprop", "ro.build.version.release"),
    abi: adb("shell", "getprop", "ro.product.cpu.abi"),
    avd: adb("shell", "getprop", "ro.boot.qemu.avd_name") || undefined,
    host: cpus()[0]?.model,
  },
  reactNative: JSON.parse(readFileSync(join(repoDir, "node_modules/react-native/package.json"), "utf8")).version,
  unit: "ms; median/p95/min over runs",
  ...(startup.length && { startup: Object.fromEntries(Object.keys(startup[0]).map((k) => [k, stats(startup.map((s) => s[k]))])) }),
  scenarios,
};

const outFile = join(repoDir, "benchmarks", `${label}.json`);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(result, null, 2) + "\n");
printTable(result);
console.log(`\nWrote ${outFile}`);

/** Cold-starts the app with `extras`, returns logcat lines up to the one `isDone` accepts. */
async function launch(extras, isDone, timeoutMs) {
  adb("shell", "am", "force-stop", PACKAGE);
  adb("logcat", "-c");
  const logcat = spawn("adb", ["logcat", "-v", "raw", "-s", "SolidMount:D", "ReactNativeJS:I"]);
  const lines = [];
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs} ms`)), timeoutMs);
    let buffer = "";
    logcat.stdout.on("data", (chunk) => {
      buffer += chunk;
      const parts = buffer.split("\n");
      buffer = parts.pop();
      for (const line of parts) {
        lines.push(line);
        if (isDone(line)) {
          clearTimeout(timer);
          resolve();
        }
      }
    });
  });
  adb("shell", "am", "start", "-n", ACTIVITY, ...extras);
  try {
    await done;
    await sleep(300); // Let the last mount lines arrive.
  } finally {
    logcat.kill();
  }
  return lines;
}

function parseSample(line) {
  const m = line.match(/\[SolidBench\] sample (\S+) (.*)/);
  if (!m) return null;
  const fields = Object.fromEntries(m[2].split(" ").map((kv) => kv.split("=")).map(([k, v]) => [k, Number(v)]));
  return { scenario: m[1], ...fields };
}

function parseMount(line) {
  const m = line.match(/\bmount start=([\d.]+) end=([\d.]+)/);
  return m ? { start: Number(m[1]), end: Number(m[2]) } : null;
}

function num(match) {
  return match ? Number(match[1]) : NaN;
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const round = (v) => Math.round(v * 1000) / 1000;
  return { median: round(at(0.5)), p95: round(at(0.95)), min: round(sorted[0]) };
}

/** A count that should be the same every run: the value, or "min–max" if it varied. */
function range(values) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? min : `${min}–${max}`;
}

function printTable({ startup, scenarios }) {
  const cell = (s) => (s ? `${s.median.toFixed(2)} (${s.p95.toFixed(2)})` : "–");
  if (startup) {
    console.log("\nStartup, median (p95), ms");
    for (const [k, s] of Object.entries(startup)) console.log(`  ${k.padEnd(16)} ${cell(s)}`);
  }
  console.log("\nScenarios, median (p95), ms");
  const times = ["js", "to scheduled", "flush", "build", "fabric commit", "layout", "mount", "total"];
  const head = ["scenario", ...times, "commits", "mounts", "created", "cloned"];
  const rows = Object.entries(scenarios).map(([name, s]) => [
    name,
    ...times.map((k) => cell(s[k])),
    ...["commits", "mounts", "created", "cloned"].map((k) => String(s[k] ?? "–")),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  for (const r of [head, ...rows]) console.log("  " + r.map((c, i) => c.padEnd(widths[i])).join("  "));
}
