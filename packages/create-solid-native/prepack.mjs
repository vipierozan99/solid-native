// Copies the repo's app templates into the package before `pnpm pack` and `pnpm publish`, so the
// published scaffolder carries them (index.mjs reads ./templates when it's there). postpack.mjs
// removes the copy, so a checkout's scaffolder keeps using the repo's templates.
import { cpSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoTemplates = resolve(here, "../../templates");
const SKIP = new Set(["node_modules", "build", ".gradle", ".cxx", ".kotlin", "local.properties", ".expo"]);

rmSync(join(here, "templates"), { recursive: true, force: true });
for (const name of ["app", "expo"]) {
  cpSync(join(repoTemplates, name), join(here, "templates", name), { recursive: true, filter: (src) => !SKIP.has(basename(src)) });
}
