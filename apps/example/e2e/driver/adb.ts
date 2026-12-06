import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * The device side of the driver: adb, for one device. `ANDROID_SERIAL` picks it when set, else
 * the only device `adb devices` lists.
 */
export class Adb {
  private constructor(readonly serial: string) {}

  static async connect(): Promise<Adb> {
    const wanted = process.env.ANDROID_SERIAL;
    const { stdout } = await run("adb", ["devices"]);
    const devices = stdout
      .split("\n")
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter(([serial, state]) => serial && state === "device")
      .map(([serial]) => serial!);
    if (wanted) {
      if (!devices.includes(wanted)) throw new Error(`ANDROID_SERIAL=${wanted} isn't among adb's devices (${devices.join(", ") || "none"}).`);
      return new Adb(wanted);
    }
    if (devices.length !== 1) {
      throw new Error(devices.length === 0 ? "No device: start an emulator (adb devices lists none)." : `Several devices (${devices.join(", ")}): set ANDROID_SERIAL.`);
    }
    return new Adb(devices[0]!);
  }

  async adb(...args: string[]): Promise<string> {
    const { stdout } = await run("adb", ["-s", this.serial, ...args], { maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  }

  /** adb's output as bytes (a screenshot). */
  async raw(...args: string[]): Promise<{ stdout: Buffer }> {
    const { stdout } = await run("adb", ["-s", this.serial, ...args], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
    return { stdout };
  }

  shell(...args: string[]): Promise<string> {
    return this.adb("shell", ...args);
  }

  /** Pixels per dp. */
  async density(): Promise<number> {
    const out = await this.shell("wm", "density");
    // "Physical density: 420", and "Override density: …" when set, which wins.
    const values = [...out.matchAll(/density:\s*(\d+)/g)].map((m) => Number(m[1]));
    const dpi = values.at(-1);
    if (!dpi) throw new Error(`Can't read the density from: ${out}`);
    return dpi / 160;
  }

  /** The screen's size in pixels ("Override size" wins over "Physical size"). */
  async size(): Promise<[width: number, height: number]> {
    const out = await this.shell("wm", "size");
    const last = [...out.matchAll(/size:\s*(\d+)x(\d+)/g)].at(-1);
    if (!last) throw new Error(`Can't read the screen size from: ${out}`);
    return [Number(last[1]), Number(last[2])];
  }

  tap(x: number, y: number): Promise<string> {
    return this.shell("input", "tap", String(Math.round(x)), String(Math.round(y)));
  }

  key(code: number): Promise<string> {
    return this.shell("input", "keyevent", String(code));
  }

  /**
   * Takes the device for this run: two runs on one device would both launch the app and tap.
   * Fails if another live process holds it. Returns the release.
   */
  lock(): () => void {
    const file = path.join(os.tmpdir(), `solid-native-e2e-${this.serial.replace(/[^\w.-]/g, "_")}.lock`);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.writeFileSync(file, String(process.pid), { flag: "wx" });
        return () => fs.rmSync(file, { force: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const holder = Number(fs.readFileSync(file, "utf8"));
        if (holder && alive(holder)) throw new Error(`Device ${this.serial} is in use by process ${holder} (${file}).`);
        fs.rmSync(file, { force: true });
      }
    }
    throw new Error(`Couldn't take ${file}.`);
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
