// The e2e driver (TypeScript) for the terminal scripts, loaded through Vite, attached to the app
// as it's running and holding the device lock, as a test run does.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Runs `fn` with the attached driver, then releases the device and the connection. */
export async function withApp(fn) {
  const { module } = await runnerImport(join(appDir, "e2e/driver/app.ts"), { configFile: false, root: appDir, logLevel: "silent" });
  const { Adb } = (await runnerImport(join(appDir, "e2e/driver/adb.ts"), { configFile: false, root: appDir, logLevel: "silent" })).module;
  const release = (await Adb.connect()).lock();
  let app;
  try {
    app = await module.App.attach();
    return await fn(app);
  } finally {
    app?.close();
    release();
  }
}

/** Runs a script's main, printing an error's message (not its stack) and failing. */
export function main(fn) {
  fn().then(
    () => process.exit(0),
    (error) => {
      // An error thrown in the app arrives with its stack in the bundle: the message is enough.
      console.error((error instanceof Error ? error.message : String(error)).split(/\n\s+at /)[0]);
      process.exit(1);
    },
  );
}
