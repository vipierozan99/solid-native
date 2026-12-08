#!/usr/bin/env node
// Publishes every package in packages/ at their one version (README, "Publishing"):
//
//   pnpm release [--dry-run] [--skip-smoke]
//   pnpm release --check 0.0.1     # only the checks after publishing, for a version on npm
//
// 1. Checks: one version across packages/, a clean tree, the version not on npm yet.
// 2. Publishes the libraries in dependency order, and the scaffolder last: while a release goes
//    out, `pnpm create @vipierozan99/solid-native` must not find a scaffolder whose packages
//    aren't there yet (dogfooding 0.0.1 hit ERR_PNPM_FETCH_404 that way).
// 3. Waits until every tarball downloads: the registry's metadata says a version is there
//    minutes before its CDN serves the tarball.
// 4. Smoke test: an app made by the published scaffolder installs from npm, passes its test and
//    typechecks. Then tags the commit v<version> (not pushed).
//
// Run it logged in to npm (`npm login`). It never pushes.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values: args } = parseArgs({
  options: { "dry-run": { type: "boolean" }, "skip-smoke": { type: "boolean" }, check: { type: "string" } },
});
const SCAFFOLDER = "@vipierozan99/create-solid-native";

const packages = readdirSync(join(repo, "packages"))
  .filter((dir) => existsSync(join(repo, "packages", dir, "package.json")))
  .map((dir) => ({ dir: join(repo, "packages", dir), json: JSON.parse(readFileSync(join(repo, "packages", dir, "package.json"), "utf8")) }))
  .filter((pkg) => !pkg.json.private);

if (args.check) {
  await waitForTarballs(args.check);
  if (!args["skip-smoke"]) smoke(args.check);
  console.log(`${args.check}: every tarball downloads${args["skip-smoke"] ? "" : ", and a new app installs, tests and typechecks"}.`);
  process.exit(0);
}

// 1. Checks.
const versions = new Set(packages.map((pkg) => pkg.json.version));
if (versions.size !== 1) fail(`packages/ must share one version; found ${[...versions].join(", ")}.`);
const [version] = versions;
if (!args["dry-run"]) {
  if (run("git", ["status", "--porcelain"], { cwd: repo }).trim()) fail("The tree has changes: commit them first.");
  if (published(SCAFFOLDER, version)) fail(`${version} is on npm already.`);
}

// 2. Publish: dependencies first, the scaffolder last.
const order = publishOrder(packages);
console.log(`Publishing ${version}: ${order.map((pkg) => pkg.json.name).join(", ")}`);
for (const pkg of order) {
  if (!args["dry-run"] && published(pkg.json.name, version)) {
    console.log(`${pkg.json.name}@${version}: on npm already (a release that stopped half way), skipped`);
    continue;
  }
  execFileSync("pnpm", ["publish", "--no-git-checks", ...(args["dry-run"] ? ["--dry-run"] : [])], { cwd: pkg.dir, stdio: "inherit" });
}
if (args["dry-run"]) process.exit(0);

// 3. and 4.
await waitForTarballs(version);
if (!args["skip-smoke"]) smoke(version);
run("git", ["tag", "-a", `v${version}`, "-m", `${version}`], { cwd: repo });
console.log(`Released ${version}, tagged v${version}. Push the tag: git push origin v${version}`);

/** Topological order over our packages' dependencies and peers, the scaffolder last. */
function publishOrder(list) {
  const byName = new Map(list.map((pkg) => [pkg.json.name, pkg]));
  const done = new Set();
  const out = [];
  const visit = (pkg, path = []) => {
    if (done.has(pkg.json.name)) return;
    if (path.includes(pkg.json.name)) fail(`A dependency cycle: ${[...path, pkg.json.name].join(" → ")}`);
    const deps = { ...pkg.json.dependencies, ...pkg.json.peerDependencies, ...pkg.json.optionalDependencies };
    for (const name of Object.keys(deps)) if (byName.has(name)) visit(byName.get(name), [...path, pkg.json.name]);
    done.add(pkg.json.name);
    out.push(pkg);
  };
  for (const pkg of list) if (pkg.json.name !== SCAFFOLDER) visit(pkg);
  const scaffolder = byName.get(SCAFFOLDER);
  if (scaffolder) out.push(scaffolder);
  return out;
}

function published(name, version) {
  try {
    return run("npm", ["view", `${name}@${version}`, "version"]).trim() === version;
  } catch {
    return false;
  }
}

/** Polls every package's tarball until it downloads, up to 20 minutes. */
async function waitForTarballs(version) {
  const urls = packages.map(({ json }) => `https://registry.npmjs.org/${json.name}/-/${json.name.split("/")[1]}-${version}.tgz`);
  const deadline = Date.now() + 20 * 60_000;
  let missing = urls;
  while (missing.length) {
    const status = await Promise.all(missing.map((url) => fetch(url, { method: "HEAD" }).then((r) => r.status, () => 0)));
    missing = missing.filter((_, i) => status[i] !== 200);
    if (!missing.length) break;
    if (Date.now() > deadline) fail(`Tarballs still missing after 20 minutes:\n${missing.join("\n")}`);
    console.log(`Waiting for ${missing.length} tarball(s) to download...`);
    await new Promise((r) => setTimeout(r, 15_000));
  }
}

/** A new app from the published scaffolder: install, its test, tsc. */
function smoke(version) {
  const dir = mkdtempSync(join(tmpdir(), "solid-native-smoke-"));
  console.log(`Smoke test in ${dir}`);
  const opts = { cwd: dir, stdio: "inherit", env: { ...process.env, CI: "1" } };
  execFileSync("pnpm", ["dlx", `${SCAFFOLDER}@${version}`, "app", "--name", "Smoke"], opts);
  const app = { ...opts, cwd: join(dir, "app") };
  execFileSync("pnpm", ["install"], app);
  execFileSync("pnpm", ["test"], app);
  execFileSync("pnpm", ["exec", "tsc", "--noEmit", "-p", "."], app);
}

function run(cmd, argv, opts = {}) {
  return execFileSync(cmd, argv, { encoding: "utf8", ...opts });
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
