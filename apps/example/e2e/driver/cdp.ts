/**
 * A CDP client for the app's JS runtime, through the dev server's inspector proxy: it connects
 * as one more debugger (the proxy allows several, so Chrome DevTools can stay open).
 */

export const METRO = `http://localhost:${process.env.RCT_METRO_PORT ?? 8081}`;

interface Target {
  id: string;
  appId?: string;
  webSocketDebuggerUrl: string;
}

export async function metroRunning(): Promise<boolean> {
  try {
    return (await (await fetch(`${METRO}/status`)).text()).includes("packager-status:running");
  } catch {
    return false;
  }
}

/** The app's debuggable runtimes the proxy lists now. */
export async function targets(appId: string): Promise<Target[]> {
  try {
    const list = (await (await fetch(`${METRO}/json/list`)).json()) as Target[];
    return list.filter((t) => t.appId === appId);
  } catch {
    return [];
  }
}

export class Cdp {
  private nextId = 1;
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  private readonly bindings = new Map<string, (payload: string) => void>();
  private closed = false;

  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = (message) => {
      const msg = JSON.parse(String(message.data)) as { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: { name: string; payload: string } };
      if (msg.id !== undefined) {
        const request = this.pending.get(msg.id);
        if (!request) return;
        this.pending.delete(msg.id);
        if (msg.error) request.reject(new Error(msg.error.message));
        else request.resolve(msg.result);
      } else if (msg.method === "Runtime.bindingCalled" && msg.params) {
        this.bindings.get(msg.params.name)?.(msg.params.payload);
      }
    };
    ws.onclose = () => {
      this.closed = true;
      for (const request of this.pending.values()) request.reject(new Error("The app's debugger connection closed (did the app exit?)."));
      this.pending.clear();
    };
  }

  static connect(target: Target): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      // The proxy accepts debuggers from the dev server's origin only.
      const ws = new WebSocket(target.webSocketDebuggerUrl, { headers: { Origin: METRO } } as never);
      ws.onopen = () => resolve(new Cdp(ws));
      ws.onerror = () => reject(new Error(`Couldn't connect to ${target.webSocketDebuggerUrl}.`));
    });
  }

  get isClosed(): boolean {
    return this.closed;
  }

  send<T = unknown>(method: string, params: object = {}): Promise<T> {
    if (this.closed) return Promise.reject(new Error("The app's debugger connection is closed."));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Evaluates `expression` in the app and returns its value (JSON-copied). Throws what it threw. */
  async evaluate<T = unknown>(expression: string): Promise<T> {
    const result = await this.send<{ result: { value?: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>("Runtime.evaluate", {
      expression,
      returnByValue: true,
      silent: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value as T;
  }

  /** Adds `name` as a function in the app that calls `listener` here with its string argument. */
  async addBinding(name: string, listener: (payload: string) => void): Promise<void> {
    this.bindings.set(name, listener);
    await this.send("Runtime.addBinding", { name });
  }

  close(): void {
    this.closed = true;
    this.ws.close();
  }
}
