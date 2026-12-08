// Removes the templates prepack.mjs copied in.
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

rmSync(join(dirname(fileURLToPath(import.meta.url)), "templates"), { recursive: true, force: true });
