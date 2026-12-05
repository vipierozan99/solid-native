import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createElementsHandler, elementsFrontendHtml, wrapCreateDevMiddleware } = require("../devtools.cjs");

/** A handler wired to a fake app that answers `Runtime.evaluate` with `answer(expression)`. */
function setup(answer: (expression: string) => unknown) {
  const toFrontend: any[] = [];
  const toDevice: any[] = [];
  let handler: any;
  const device = {
    sendMessage(message: any) {
      toDevice.push(message);
      queueMicrotask(() => {
        const result = message.method === "Runtime.evaluate" ? { result: { type: "object", value: answer(message.params.expression) } } : {};
        // Like the proxy: the device's replies go through the handler first.
        if (!handler.handleDeviceMessage({ id: message.id, result })) toFrontend.push({ id: message.id, result });
      });
    },
  };
  handler = createElementsHandler({ device, debugger: { sendMessage: (m: any) => toFrontend.push(m) } });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { handler, toFrontend, toDevice, flush };
}

describe("the Elements tab's dev-server handler", () => {
  it("answers DOM requests by calling the app's devtools global, with the frontend's ids", async () => {
    const { handler, toFrontend, toDevice, flush } = setup((expression) => (expression.includes(".document(3)") ? { nodeId: 1, nodeName: "#document" } : [{ nodeId: 4 }]));
    expect(handler.handleDebuggerMessage({ id: 7, method: "DOM.enable" })).toBe(true);
    expect(handler.handleDebuggerMessage({ id: 8, method: "DOM.getDocument", params: { depth: 3 } })).toBe(true);
    expect(handler.handleDebuggerMessage({ id: 9, method: "DOM.requestChildNodes", params: { nodeId: 2 } })).toBe(true);
    await flush();
    expect(toDevice[0]).toMatchObject({ method: "Runtime.addBinding", params: { name: "__solidNativeDevtoolsEmit" } });
    expect(toDevice[1].params.expression).toContain("__SOLID_NATIVE_DEVTOOLS__.document(3)");
    expect(toFrontend).toEqual(
      expect.arrayContaining([
        { id: 7, result: {} },
        { id: 8, result: { root: { nodeId: 1, nodeName: "#document" } } },
        { method: "DOM.setChildNodes", params: { parentId: 2, nodes: [{ nodeId: 4 }] } },
        { id: 9, result: {} },
      ]),
    );
    // Its own requests' replies never reach the frontend.
    expect(toFrontend.filter((m) => m.id >= 1_000_000_000)).toEqual([]);
  });

  it("builds box models from the app's layout and leaves other domains to the app", async () => {
    const { handler, toFrontend, flush } = setup(() => [10, 20, 100, 50]);
    handler.handleDebuggerMessage({ id: 1, method: "DOM.getBoxModel", params: { nodeId: 4 } });
    expect(handler.handleDebuggerMessage({ id: 2, method: "Runtime.evaluate", params: { expression: "1" } })).toBeUndefined();
    expect(handler.handleDebuggerMessage({ id: 3, method: "Network.enable" })).toBeUndefined();
    await flush();
    expect(toFrontend).toEqual([{ id: 1, result: { model: expect.objectContaining({ content: [10, 20, 110, 20, 110, 70, 10, 70], width: 100, height: 50 }) } }]);
  });

  it("turns the app's binding calls into the events they carry", () => {
    const { handler, toFrontend } = setup(() => null);
    const events = [{ method: "DOM.attributeModified", params: { nodeId: 4, name: "style", value: "flex: 1" } }];
    expect(handler.handleDeviceMessage({ method: "Runtime.bindingCalled", params: { name: "__solidNativeDevtoolsEmit", payload: JSON.stringify(events) } })).toBe(true);
    expect(handler.handleDeviceMessage({ method: "Runtime.bindingCalled", params: { name: "other", payload: "x" } })).toBeUndefined();
    expect(toFrontend).toEqual(events);
  });

  it("serves RN's DevTools page with the Elements panel registered before its entry", () => {
    const frontend = require(require.resolve("@react-native/debugger-frontend", { paths: [require.resolve("@react-native/dev-middleware")] }));
    const html: string = elementsFrontendHtml(frontend);
    expect(html.indexOf("panels/elements/elements-meta.js")).toBeGreaterThan(0);
    expect(html.indexOf("panels/elements/elements-meta.js")).toBeLessThan(html.indexOf("entrypoints/rn_fusebox/rn_fusebox.js"));
  });

  it("keeps a handler the dev server's caller passes (Expo's CLI), after its own", () => {
    let options: any;
    const original = Object.assign((o: any) => ((options = o), { middleware: () => {}, websocketEndpoints: {} }), { __dir: require.resolve("@react-native/dev-middleware") });
    const theirs = { handleDebuggerMessage: vi.fn(), handleDeviceMessage: vi.fn() };
    wrapCreateDevMiddleware(original)({ serverBaseUrl: "http://localhost:8081", unstable_customInspectorMessageHandler: () => theirs });
    const composed = options.unstable_customInspectorMessageHandler({ device: { sendMessage() {} }, debugger: { sendMessage() {} } });
    composed.handleDebuggerMessage({ id: 1, method: "Network.enable" });
    composed.handleDebuggerMessage({ id: 2, method: "DOM.enable" });
    expect(theirs.handleDebuggerMessage).toHaveBeenCalledTimes(1);
    expect(theirs.handleDebuggerMessage).toHaveBeenCalledWith({ id: 1, method: "Network.enable" });
  });
});
