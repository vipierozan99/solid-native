#!/usr/bin/env node
// Creates a Solid Native app from templates/app (docs/dx.md, "New app"):
//
//   node packages/create-solid-native/index.mjs <dir> [--name MyApp] [--package com.example.myapp] [--expo]
//
// --expo: on Expo's tooling (templates/expo over templates/app; docs/dx.md, "Expo"): no
//   android/ (`expo prebuild` makes it), Expo's Metro config and CLI, @vipierozan99/solid-native-expo's
//   config plugin. Outside this repo only: Expo would be installed into the workspace.
//
// --name: the app's name (app.json, the registered component, the Android project). Default:
//   <dir>'s last part, in PascalCase.
// --package: the Android application id and Kotlin package. Default: com.<name, lowercase>.
//
// Installed from npm (`npm create @vipierozan99/solid-native <dir>`), it carries the templates
// (copied in by prepack) and the app depends on the packages of the same version on npm.
//
// Run from this repo's checkout instead: inside its pnpm workspace (apps/<dir>), the app uses the
// workspace packages, as the example does: run `pnpm install` at the root. Anywhere else, the
// packages are packed from this checkout into the app's vendor/ and installed from there
// (`file:` tarballs: Metro doesn't follow `link:`s out of the app, and they'd bring this repo's
// solid-js too), so the app runs this checkout's code, published or not.
//
// Outside the workspace the app gets its own node_modules: run `pnpm install` in it. The
// template's paths assume a hoisted layout; pnpm-workspace.yaml and .npmrc set it.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
/** Installed from npm: the templates came with the package (prepack.mjs). */
const published = existsSync(join(here, "templates"));
const templates = published ? join(here, "templates") : join(repo, "templates");
const template = join(templates, "app");
const expoTemplate = join(templates, "expo");
/** The version of the packages a published scaffolder's app gets: its own. */
const VERSION = JSON.parse(readFileSync(join(here, "package.json"), "utf8")).version;
/** What the Expo variant installs: Expo SDK 58. */
const EXPO_VERSION = "~58.1.1";
/** The RN that Expo SDK 58 pins, in place of the bare template's. */
const EXPO_RN = { "react-native": "0.88.1", "@react-native/babel-preset": "0.88.1", "@react-native/metro-config": "0.88.1" };

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { name: { type: "string" }, package: { type: "string" }, expo: { type: "boolean" } },
});
if (positionals.length !== 1) {
  console.error("Usage: create-solid-native <dir> [--name MyApp] [--package com.example.myapp] [--expo]");
  process.exit(1);
}
const target = resolve(positionals[0]);
const name = args.name ?? pascal(basename(target));
const pkg = args.package ?? `com.${name.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) fail(`--name must be PascalCase letters and digits: ${name}`);
if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg)) fail(`--package must look like com.example.app: ${pkg}`);
if (existsSync(target) && readdirSync(target).length > 0) fail(`${target} exists and isn't empty`);

// In the workspace: apps/<dir> or templates/<dir>, two levels down, like the template.
const inWorkspace = !published && [join(repo, "apps"), join(repo, "templates")].includes(dirname(target));
const expo = args.expo === true;
if (expo && inWorkspace) fail("--expo makes an app outside this repo: Expo would be installed into the workspace.");

const SKIP = new Set(["node_modules", "build", ".gradle", ".cxx", ".kotlin"]);
// The Expo variant has no android/: prebuild makes it.
const skipped = (src) => SKIP.has(basename(src)) || (expo && src === join(template, "android"));
cpSync(template, target, { recursive: true, filter: (src) => !skipped(src) });
renameSync(join(target, "gitignore"), join(target, ".gitignore"));
// npm's tarballs drop the executable bit.
if (existsSync(join(target, "android/gradlew"))) chmodSync(join(target, "android/gradlew"), 0o755);

if (expo) {
  cpSync(expoTemplate, target, { recursive: true });
  toExpo();
} else {
  // The Kotlin package's folder.
  const javaRoot = join(target, "android/app/src/main/java");
  const from = join(javaRoot, "com/hellosolid");
  const to = join(javaRoot, ...pkg.split("."));
  mkdirSync(to, { recursive: true });
  for (const file of readdirSync(from)) renameSync(join(from, file), join(to, file));
  rmSync(join(javaRoot, "com/hellosolid"), { recursive: true });
  removeEmptyDirs(join(javaRoot, "com"));
}

const kebab = name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
for (const file of walk(target)) {
  if (!/\.(json|js|mjs|mts|ts|tsx|kt|gradle|xml|properties|md)$|gitignore$/.test(file)) continue;
  let text = readFileSync(file, "utf8");
  const before = text;
  text = text.replaceAll("com.hellosolid", pkg).replaceAll("HelloSolid", name).replaceAll("hello-solid", kebab);
  if (!inWorkspace) text = outsideRepo(file, text);
  if (text !== before) writeFileSync(file, text);
}
if (!inWorkspace) {
  // pnpm 11 reads nodeLinker from pnpm-workspace.yaml, older ones from .npmrc.
  // From npm: pnpm 11 holds back packages younger than its minimumReleaseAge, and ours come out
  // together, so a release would be held back whole for its first day.
  writeFileSync(
    join(target, "pnpm-workspace.yaml"),
    "nodeLinker: hoisted\n" + (published ? 'minimumReleaseAgeExclude:\n  - "@vipierozan99/*"\n' : ""),
  );
  writeFileSync(join(target, ".npmrc"), "node-linker=hoisted\n");
  if (!published) packVendored();
}

console.log(`Created ${name} (${pkg}) in ${target}${expo ? ", on Expo" : ""}`);
console.log(
  expo
    ? "Next, in the app: pnpm install, pnpm prebuild (makes android/), and pnpm android."
    : inWorkspace
      ? "Next: pnpm install (at the repo root), then in the app: pnpm start, and pnpm android."
      : "Next, in the app: pnpm install, pnpm start, and pnpm android.",
);

/**
 * The Expo variant's package.json and .gitignore: Expo's CLI in place of RN's, and
 * @vipierozan99/solid-native-expo (packed into vendor/ with the rest). android/ and ios/ are prebuild's.
 */
function toExpo() {
  const file = join(target, "package.json");
  const json = JSON.parse(readFileSync(file, "utf8"));
  json.scripts = {
    ...json.scripts,
    // Expo's TypeScript setup would ask for @types/react; Solid has its own JSX types.
    start: "EXPO_NO_TYPESCRIPT_SETUP=1 expo start",
    android: "EXPO_NO_TYPESCRIPT_SETUP=1 expo run:android",
    prebuild: "expo prebuild -p android",
  };
  json.dependencies = { ...json.dependencies, expo: EXPO_VERSION, "@vipierozan99/solid-native-expo": "workspace:*" };
  for (const deps of [json.dependencies, json.devDependencies]) {
    for (const dep in deps) if (dep in EXPO_RN) deps[dep] = EXPO_RN[dep];
  }
  for (const dep of ["@react-native-community/cli", "@react-native/community-cli-plugin"]) delete json.devDependencies[dep];
  writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
  const ignore = join(target, ".gitignore");
  writeFileSync(ignore, readFileSync(ignore, "utf8") + "\n# Expo: android/ and ios/ are made by `expo prebuild`\n/android\n/ios\n.expo/\n");
}

/** Rewrites the template's monorepo paths for an app with its own node_modules. */
function outsideRepo(file, text) {
  const rel = relative(target, file).split(sep).join("/");
  // The template's note about the repo's node_modules.
  text = text.replace(/[ \t]*\/\/ node_modules: the solid-native repo[^\n]*\n[ \t]*\/\/ rewrites these paths[^\n]*\n/, "");
  if (rel === "android/settings.gradle") return text.replaceAll("../../../node_modules", "../node_modules");
  if (rel === "android/app/build.gradle") {
    return text.replaceAll("$rootDir/../../../node_modules", "$rootDir/../node_modules").replaceAll("../../../../node_modules", "../../node_modules");
  }
  if (rel === "metro.config.js") {
    return text
      .replace(/\/\/ root: [^\n]*\n\/\/ [^\n]*\n/, "")
      .replace("const path = require('path');\n", "")
      .replace(", { root: path.resolve(__dirname, '../..') }", "");
  }
  if (rel === "package.json") {
    // From npm, the same version as this scaffolder; from a checkout, the tarballs packVendored writes.
    return text.replace(/"@vipierozan99\/solid-native-([a-z-]+)": "workspace:\*"/g, (_, dir) =>
      `"@vipierozan99/solid-native-${dir}": "${published ? VERSION : `file:./vendor/${tarball(dir)}`}"`,
    );
  }
  return text;
}

/** The tarball `pnpm pack` makes of packages/<dir>. */
function tarball(dir) {
  const { name, version } = JSON.parse(readFileSync(join(repo, "packages", dir, "package.json"), "utf8"));
  return `${name.replace("@", "").replace("/", "-")}-${version}.tgz`;
}

/** Packs the Solid Native packages the app depends on into its vendor/. */
function packVendored() {
  const deps = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
  const vendor = join(target, "vendor");
  mkdirSync(vendor);
  for (const spec of Object.values({ ...deps.dependencies, ...deps.devDependencies })) {
    const match = /^file:\.\/vendor\/vipierozan99-solid-native-([a-z-]+)-\d/.exec(spec);
    if (!match) continue;
    // pnpm pack rewrites workspace:* to the packages' versions.
    execFileSync("pnpm", ["pack", "--pack-destination", vendor], { cwd: join(repo, "packages", match[1]), stdio: "ignore" });
  }
}

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function removeEmptyDirs(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return;
  for (const entry of readdirSync(dir)) removeEmptyDirs(join(dir, entry));
  if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true });
}

function pascal(text) {
  return text.replace(/(^|[-_\s]+)([a-z0-9])/gi, (_, __, c) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, "");
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
