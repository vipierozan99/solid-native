import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROTOCOL_FILES } from "./protocol-hashes";

/**
 * @vipierozan99/solid-native-gestures speaks RNGH's internal JS-to-native protocol (docs/gestures.md,
 * decision 1): its turbo module and host component specs, its states, its per-gesture native
 * config keys, its event state machine and its relation rules. These are the RNGH files that
 * define them, as of 3.5.1. When an upgrade changes one, this fails: read the diff, update
 * src/ to match, check the gestures on device, then regenerate protocol-hashes.ts.
 */
describe("react-native-gesture-handler protocol", () => {
  const root = dirname(createRequire(import.meta.url).resolve("react-native-gesture-handler/package.json"));

  it("is the version the package was written against", () => {
    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
    expect(version).toBe("3.5.1");
  });

  it("has the specs, config keys and event rules the package was written against", () => {
    const changed = Object.entries(PROTOCOL_FILES)
      .filter(([file, hash]) => createHash("sha256").update(readFileSync(join(root, file))).digest("hex") !== hash)
      .map(([file]) => file);
    expect(changed).toEqual([]);
  });
});
