import { Adb } from "./adb";
import { METRO, metroRunning } from "./cdp";

/** Checks what the run needs, and takes the device for it. */
export default async function setup(): Promise<() => void> {
  if (!(await metroRunning())) {
    throw new Error(`No dev server at ${METRO}. Start it: pnpm --filter solid-native-example start`);
  }
  const adb = await Adb.connect();
  return adb.lock();
}
