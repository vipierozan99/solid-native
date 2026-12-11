import type { TestDiagnostic, TestNode } from "@vipierozan99/solid-native-renderer";
import type { ComponentState, StateEntry, StateTarget } from "@vipierozan99/solid-native-renderer/state-access";
import { Adb } from "./adb";
import { Cdp, targets } from "./cdp";
import { decodePng, type Image } from "./image";
import { Trace, type TraceEvent } from "./trace";

export type { ComponentState, StateEntry, StateTarget, TestDiagnostic, TestNode };

/** A component's state in the app, by name (`App.state`). */
export interface StateHandle {
  /** One value (`todos`, `createTodos.todos`, or a path in one: `settings.theme`), as JSON. */
  get<T = unknown>(name: string): Promise<T>;
  /** Writes a signal or a store (or a path in one) as its setter would, then waits for idle. A memo can't be set. */
  set(name: string, value: unknown, options?: { timeout?: number; ignore?: string[] }): Promise<void>;
  /** Every node, with its kind and value. */
  values(): Promise<ComponentState>;
  /** Prints the component's state and the components below it, and returns it. */
  dump(): Promise<string>;
}
export { Trace };

const PACKAGE = "com.solidexample";
const ACTIVITY = `${PACKAGE}/.MainActivity`;
const AGENT = "__SOLID_NATIVE_TEST__";
/** packages/renderer/src/test-agent.ts's TEST_BINDING. */
const BINDING = "__solidNativeTestEmit";
const KEY_BACK = 4;
/** A native stack header's height on Android (the Material toolbar), dp. */
const HEADER = 56;

export interface ActionOptions {
  /** Wait for the app to be idle afterwards (default). False returns as soon as it's sent. */
  wait?: boolean;
  /** How long `idle()` may take, ms. Default 10 s. */
  timeout?: number;
  /** Busy conditions `idle()` leaves out, by name (`"animations"` for one that repeats forever). */
  ignore?: string[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The example app on a device, for a scenario test (docs/testing.md, L3): launches it over adb,
 * drives it with adb input, and reads its state from the test agent in the app over CDP. Needs
 * the debug build installed and Metro running.
 */
/** An input's state as the app's ImeDriver logs it, after a step. */
/** The ImeDriver's steps (its doc lists what each does). */
export type ImeOp =
  | "compose" | "commit" | "finish" | "state" | "select" | "delete" | "region" | "batch" | "endbatch" | "correct"
  | "paste" | "autofill" | "a11y" | "undo" | "action";

export interface ImeState {
  text: string;
  selection: { start: number; end: number };
  composing: { start: number; end: number } | null;
}

export class App {
  private cdp: Cdp | undefined;
  private nextIdle = 1;
  private size: [number, number] | undefined;
  private readonly idles = new Map<number, (result: { ok: boolean; error?: string }) => void>();

  private constructor(
    readonly adb: Adb,
    /** Pixels per dp. */
    readonly density: number,
  ) {}

  static async launch(): Promise<App> {
    const adb = await Adb.connect();
    return new App(adb, await adb.density());
  }

  /** Connects to the app as it's running now, without restarting it: for a terminal (`pnpm e2e:state`). */
  static async attach(): Promise<App> {
    const app = await App.launch();
    const [target] = await targets(PACKAGE);
    if (!target) throw new Error("The app isn't running: the dev server lists no debuggable runtime for it.");
    const cdp = await Cdp.connect(target);
    if (!(await cdp.evaluate<boolean>(`typeof ${AGENT} === "object"`))) {
      cdp.close();
      throw new Error(`The app has no ${AGENT} (a release build, or the bundle hasn't run yet).`);
    }
    await cdp.addBinding(BINDING, (payload) => app.received(payload));
    app.cdp = cdp;
    return app;
  }

  /** Evaluates `expression` in the app's runtime and returns its value as JSON (`pnpm e2e:eval`). */
  evaluate<T = unknown>(expression: string): Promise<T> {
    return this.agent().evaluate<T>(expression);
  }

  /**
   * Starts the app afresh on a screen: a playground demo by id (Playground.tsx), or one of
   * Root.tsx's screens with a scenario. Resolves once the app's JS is up and idle.
   */
  async open(screen: string, scenario?: string, options: { timeout?: number; ignore?: string[] } = {}): Promise<void> {
    const extras = ["--es", "screen", screen, ...(scenario ? ["--es", "scenario", scenario] : [])];
    await this.start(["-n", ACTIVITY, ...extras], `open("${screen}")`, options);
  }

  /**
   * Starts the app afresh from a deep link (an `android.intent.action.VIEW` intent for `url`), as
   * a link tapped elsewhere would. Resolves once the app's JS is up and idle.
   */
  async openURL(url: string, options: { timeout?: number; ignore?: string[] } = {}): Promise<void> {
    await this.start(["-a", "android.intent.action.VIEW", "-d", url, PACKAGE], `openURL("${url}")`, options);
  }

  /**
   * Sends a deep link to the running app (its activity is `singleTask`, so it gets the intent
   * and JS gets Linking's `url` event), then waits for idle.
   */
  async sendURL(url: string, options: ActionOptions = {}): Promise<void> {
    await this.adb.shell("am", "start", "-a", "android.intent.action.VIEW", "-d", url, PACKAGE);
    // The intent reaches JS as an event, not an input: give it a moment to start what it starts.
    await sleep(300);
    if (options.wait !== false) await this.idle({ timeout: options.timeout, ignore: options.ignore });
  }

  private async start(args: string[], what: string, { timeout = 60_000, ignore }: { timeout?: number; ignore?: string[] }): Promise<void> {
    this.cdp?.close();
    this.cdp = undefined;
    await this.adb.adb("reverse", "tcp:8081", "tcp:8081");
    await this.adb.shell("am", "force-stop", PACKAGE);
    // The old runtime's page goes with the process: wait, so we don't connect to it.
    const deadline = Date.now() + timeout;
    while ((await targets(PACKAGE)).length > 0 && Date.now() < deadline) await sleep(100);
    await this.adb.shell("am", "start", ...args);
    let lastError = "no debuggable runtime listed by the dev server (is the debug build installed?)";
    while (Date.now() < deadline) {
      const [target] = await targets(PACKAGE);
      if (target) {
        try {
          const cdp = await Cdp.connect(target);
          if (await cdp.evaluate<boolean>(`typeof ${AGENT} === "object"`)) {
            await cdp.addBinding(BINDING, (payload) => this.received(payload));
            this.cdp = cdp;
            await this.idle({ timeout: Math.max(1000, deadline - Date.now()), ignore });
            return;
          }
          lastError = `the app has no ${AGENT} (a release build, or the bundle hasn't run yet)`;
          cdp.close();
        } catch (error) {
          lastError = String(error);
        }
      }
      await sleep(250);
    }
    throw new Error(`${what}: the app didn't come up in ${timeout} ms: ${lastError}.`);
  }

  private agent(): Cdp {
    if (!this.cdp || this.cdp.isClosed) throw new Error("Not connected to the app: call open() first (or the app exited).");
    return this.cdp;
  }

  private call<T>(fn: string, ...args: unknown[]): Promise<T> {
    return this.agent().evaluate<T>(`${AGENT}.${fn}(${args.map((a) => JSON.stringify(a)).join(", ")})`);
  }

  private received(payload: string): void {
    const message = JSON.parse(payload) as { id: number; ok: boolean; error?: string };
    this.idles.get(message.id)?.(message);
    this.idles.delete(message.id);
  }

  /**
   * Resolves when the app is idle: no commit pending, no animation or layout transition
   * running, no screen transition unfinished, for two frames. With `afterInput` (an `inputs()`
   * count), an input must have arrived after it first.
   */
  async idle({ timeout = 10_000, afterInput, ignore = [] }: { timeout?: number; afterInput?: number; ignore?: string[] } = {}): Promise<void> {
    const id = this.nextIdle++;
    const result = new Promise<{ ok: boolean; error?: string }>((resolve) => this.idles.set(id, resolve));
    await this.call("idle", id, timeout, afterInput ?? null, ignore);
    // The agent answers by its own clock; this is for a runtime that died meanwhile.
    const { ok, error } = await Promise.race([
      result,
      sleep(timeout + 5000).then(() => ({ ok: false, error: `no answer from the app in ${timeout + 5000} ms` })),
    ]);
    this.idles.delete(id);
    if (!ok) throw new Error(`idle(): ${error}`);
  }

  /** Every host node with this testID, in tree order (views kept for an exit included). */
  queryAll(testID: string): Promise<TestNode[]> {
    return this.call("queryAll", testID);
  }

  /** The one node with this testID; throws if there are none or several. */
  async query(testID: string): Promise<TestNode> {
    const nodes = await this.queryAll(testID);
    if (nodes.length !== 1) throw new Error(`query("${testID}"): ${nodes.length} nodes have it, expected 1.`);
    return nodes[0]!;
  }

  /** Waits until a node with this testID exists (and passes `until`), polling. */
  async waitFor(testID: string, until: (node: TestNode) => boolean = () => true, { timeout = 10_000 } = {}): Promise<TestNode> {
    const deadline = Date.now() + timeout;
    let seen: TestNode[] = [];
    while (Date.now() < deadline) {
      seen = await this.queryAll(testID);
      const match = seen.find(until);
      if (match) return match;
      await sleep(100);
    }
    throw new Error(`waitFor("${testID}"): ${seen.length === 0 ? "no node has it" : `${seen.length} nodes have it, none matched`} after ${timeout} ms.`);
  }

  /** Calls a probe (`addTestProbe` in the app), e.g. `layoutTransitions` for the animator's counters. */
  probe<T = Record<string, number>>(name: string, ...args: unknown[]): Promise<T> {
    return this.call("probe", name, ...args);
  }

  /**
   * The state of the component a view with this `testID` stands for (`index` picks one of several
   * views, `component` a component by name; `null`: the app's top-level state), by the names the babel preset gives signals,
   * memos and stores in dev builds (docs/testing.md, "App state"). For arranging and checking:
   * act through input.
   */
  state(testID: string | null, target: StateTarget = {}): StateHandle {
    return {
      get: <T = unknown>(name: string) => this.call<T>("get", testID, name, target),
      set: async (name: string, value: unknown, options: { timeout?: number; ignore?: string[] } = {}) => {
        await this.call("set", testID, name, value, target);
        await this.idle(options);
      },
      values: () => this.call<ComponentState>("state", testID, target),
      dump: async () => {
        const text = await this.call<string>("dump", testID, target);
        console.log(text);
        return text;
      },
    };
  }

  /** Polls `read` until `predicate` holds for what it returns; returns that value. */
  async until<T>(read: () => Promise<T>, predicate: (value: T) => boolean, { timeout = 10_000 } = {}): Promise<T> {
    const deadline = Date.now() + timeout;
    let last: T | undefined;
    while (Date.now() < deadline) {
      last = await read();
      if (predicate(last)) return last;
      await sleep(100);
    }
    throw new Error(`until(): not true after ${timeout} ms; last value: ${JSON.stringify(last)}`);
  }

  /** Whether the soft keyboard is up, as the input method service says. */
  async keyboardShown(): Promise<boolean> {
    return /mInputShown=true/.test(await this.adb.adb("shell", "dumpsys", "input_method"));
  }

  /**
   * The dev diagnostics the app raised (docs/diagnostics.md), Solid's and Solid Native's, since
   * it started or the last call: each call takes them.
   */
  diagnostics(): Promise<TestDiagnostic[]> {
    return this.probe<TestDiagnostic[]>("diagnostics", "take");
  }

  /** Starts recording the layout animator's and the overlay's trace, dropping anything before. */
  async startTrace(): Promise<void> {
    await this.probe("layoutTrace", "start");
  }

  /** What was recorded since `startTrace` or the last take. Recording goes on. */
  async takeTrace(): Promise<Trace> {
    return new Trace(await this.probe<TraceEvent[]>("layoutTrace", "take"));
  }

  /** What keeps the app from idle right now, by name. */
  busy(): Promise<string[]> {
    return this.call("busy");
  }

  /** The screen as it's drawn now, in device pixels (`adb exec-out screencap -p`, ~100 ms or more). */
  async screenshot(): Promise<Image> {
    const { stdout } = await this.adb.raw("exec-out", "screencap", "-p");
    return decodePng(stdout);
  }

  /** A dp rect (`TestNode.rect`) in device pixels. */
  toPixels([x, y, width, height]: [number, number, number, number]): [number, number, number, number] {
    const d = this.density;
    return [x * d, y * d, width * d, height * d];
  }

  /** The part of a screenshot the view with this testID covers. Wait for idle first. */
  async snapshot(testID: string): Promise<Image> {
    const node = await this.query(testID);
    if (!node.rect) throw new Error(`snapshot("${testID}"): it has no layout yet.`);
    const image = await this.screenshot();
    return image.crop(...this.toPixels(node.rect));
  }

  /** Taps the center of the view with this testID, with a real touch (adb input). */
  async tap(testID: string, options: ActionOptions = {}): Promise<void> {
    const node = await this.query(testID);
    if (!node.rect) throw new Error(`tap("${testID}"): it has no layout yet.`);
    const [x, y, width, height] = node.rect;
    await this.input(() => this.adb.tap((x + width / 2) * this.density, (y + height / 2) * this.density), options);
  }

  /** Taps a point on the screen, in dp: for native views that aren't host nodes (a tab bar's items). */
  tapAt(x: number, y: number, options: ActionOptions = {}): Promise<void> {
    return this.input(() => this.adb.tap(x * this.density, y * this.density), options);
  }

  /**
   * Types `text` into the focused input as key events (`adb shell input text`), several per
   * frame, as a fast typist; no composing word (see `ime`).
   */
  typeText(text: string, options: ActionOptions = {}): Promise<void> {
    // input text's own escapes: a space is %s; quote for the device's shell.
    const escaped = text.replace(/ /g, "%s").replace(/(["'`\\$&|;<>()])/g, "\\$1");
    return this.input(() => this.adb.shell("input", "text", escaped), options);
  }

  /**
   * Plays a keyboard on the focused input (the app's ImeDriver), a whole sequence at once: the
   * system keyboard ends a composing word it didn't start, so one can't be kept between calls.
   * `compose` sets the composing word, `commit` commits text, `finish` ends the composition;
   * the rest are in ImeDriver.kt (a selection, a batch edit, paste, autofill, undo...).
   * Returns what native had after each step (writes it posted included).
   */
  async ime(steps: [op: ImeOp, text?: string][], options: ActionOptions = {}): Promise<ImeState[]> {
    // Encoded whole: adb runs the command in the device's shell, where ( ) ' ! * mean something.
    const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const ops = steps.map(([op, text = ""]) => `${op}=${encode(text)}`).join(",");
    await this.adb.shell("logcat", "-c");
    await this.input(() => this.adb.shell("am", "broadcast", "-a", "com.solidexample.IME", "-p", "com.solidexample", "--es", "ops", ops), options);
    for (const end = Date.now() + 5_000; Date.now() < end; await sleep(100)) {
      const log = await this.adb.shell("logcat", "-d", "-s", "ImeDriver:I");
      if (!/ done$/m.test(log)) continue;
      return [...log.matchAll(/step \d+ \w+ text=\[(.*)\] selection=(-?\d+),(-?\d+) composing=(-?\d+),(-?\d+)$/gm)].map((m) => ({
        text: m[1]!,
        selection: { start: Number(m[2]), end: Number(m[3]) },
        composing: m[4] === "-1" ? null : { start: Number(m[4]), end: Number(m[5]) },
      }));
    }
    throw new Error(`ime(${ops}): the app's ImeDriver didn't finish (is the input focused?).`);
  }

  /** Android's key event `code` (67: Backspace, 66: Enter, 21/22: left/right). */
  key(code: number, options: ActionOptions = {}): Promise<void> {
    return this.input(() => this.adb.key(code), options);
  }

  /**
   * The text the native view holds (the accessibility tree, through uiautomator), not what JS
   * has seen: for checking that a write reached native.
   */
  async nativeText(testID: string): Promise<string> {
    await this.adb.shell("uiautomator", "dump", "/sdcard/solid-e2e.xml");
    const xml = await this.adb.shell("cat", "/sdcard/solid-e2e.xml");
    const node = [...xml.matchAll(/<node [^>]*>/g)].map((m) => m[0]).find((n) => n.includes(`resource-id="${testID}"`));
    if (!node) throw new Error(`nativeText("${testID}"): no native view has it.`);
    const text = /\btext="([^"]*)"/.exec(node)?.[1] ?? "";
    // An empty input reports its placeholder as its text.
    if (text !== "" && text === /\bhint="([^"]*)"/.exec(node)?.[1]) return "";
    return text.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  }

  /** Android's Back. */
  back(options: ActionOptions = {}): Promise<void> {
    return this.input(() => this.adb.key(KEY_BACK), options);
  }

  /**
   * Taps a native stack header's back arrow: the header of the screen whose content holds
   * `below` (a view at the content's top, such as the screen's root). The arrow is the
   * toolbar's navigation button, at its start, in the 56 dp bar right above the content.
   */
  async headerBack(below: string, options: ActionOptions = {}): Promise<void> {
    const node = await this.query(below);
    if (!node.rect) throw new Error(`headerBack("${below}"): it has no layout yet.`);
    const y = node.rect[1] - HEADER / 2;
    if (y < 0) throw new Error(`headerBack("${below}"): no header above it (its top is at ${node.rect[1]} dp).`);
    await this.input(() => this.adb.tap((HEADER / 2) * this.density, y * this.density), options);
  }

  /** The screen's size in dp. */
  async screenSize(): Promise<[width: number, height: number]> {
    this.size ??= (await this.adb.size()).map((px) => px / this.density) as [number, number];
    return this.size;
  }

  /**
   * Scrolls the view with this testID fully on screen (with a margin, clear of the system bars),
   * swiping in the screen's middle: for a row further down a list.
   */
  async reveal(testID: string, { margin = 80, attempts = 20, ...options }: ActionOptions & { margin?: number; attempts?: number } = {}): Promise<TestNode> {
    const [width, screenHeight] = await this.screenSize();
    for (let i = 0; i < attempts; i++) {
      const node = await this.query(testID);
      if (!node.rect) throw new Error(`reveal("${testID}"): it has no layout yet.`);
      // Above the keyboard while it's up: a tap under it would type.
      const keyboard = (await this.probe("keyboard").catch(() => null)) as { screenY: number } | null;
      const height = keyboard ? Math.min(screenHeight, keyboard.screenY) : screenHeight;
      const [, y, , h] = node.rect;
      const below = y + h - (height - margin);
      const above = margin - y;
      if (below <= 0 && above <= 0) return node;
      // At most half a screen a swipe, slow enough not to fling.
      const dy = below > 0 ? -Math.min(below + 20, height / 2) : Math.min(above + 20, height / 2);
      await this.swipe(width / 2, height / 2 - dy / 2, 0, dy, 600, options);
      // A scroll's momentum isn't something idle() knows: wait until the view stops moving, or a
      // tap would only stop the scroll.
      let last = node.rect[1];
      for (let still = 0; still < 2; ) {
        await sleep(100);
        const now = (await this.query(testID)).rect?.[1];
        still = now === last ? still + 1 : 0;
        last = now ?? last;
      }
    }
    throw new Error(`reveal("${testID}"): still not on screen after ${attempts} swipes.`);
  }

  private async input(send: () => Promise<unknown>, { wait = true, timeout, ignore }: ActionOptions): Promise<void> {
    // Not waiting, it doesn't ask JS anything: JS may be busy (a test blocking it on purpose).
    if (!wait) return void (await send());
    const before = await this.call<number>("inputs");
    await send();
    await this.idle({ timeout, afterInput: before, ignore });
  }

  /**
   * A finger dragged from (x, y) by (dx, dy), dp, over `duration` ms (adb input swipe): real
   * touches, so gestures see a pan.
   */
  swipe(x: number, y: number, dx: number, dy: number, duration = 400, options: ActionOptions = {}): Promise<void> {
    const d = this.density;
    const px = (v: number) => String(Math.round(v * d));
    return this.input(() => this.adb.shell("input", "swipe", px(x), px(y), px(x + dx), px(y + dy), String(duration)), options);
  }

  close(): void {
    this.cdp?.close();
    this.cdp = undefined;
  }
}
