// @ts-check
/**
 * The Elements tab in RN DevTools for a Solid Native app (docs/devtools.md).
 *
 * RN DevTools is Chrome DevTools' frontend talking CDP to the app through the dev server's
 * inspector proxy (@react-native/dev-middleware). The app's runtime (Hermes) has no DOM, so
 * RN's frontend leaves the Elements panel out and the app rejects its requests. This adds both
 * halves:
 * - The frontend page with the Elements panel registered: the same files RN serves, plus
 *   `panels/elements/elements-meta.js`.
 * - A custom message handler on the proxy (its `unstable_customInspectorMessageHandler`): it
 *   answers the DOM, CSS and Overlay domains by calling the renderer's
 *   `__SOLID_NATIVE_DEVTOOLS__` in the app with `Runtime.evaluate`, and turns the app's
 *   `Runtime.bindingCalled` reports into DOM events.
 *
 * Neither `react-native start` nor `expo start` lets the app's config pass the handler, but
 * both call `createDevMiddleware` after loading metro.config.js: `installDevtools` wraps it
 * there (and keeps a handler Expo's CLI passes, for its own network panel).
 */
const fs = require('node:fs');
const path = require('node:path');

const BINDING = '__solidNativeDevtoolsEmit';
const API = 'globalThis.__SOLID_NATIVE_DEVTOOLS__';
/** Domains the app's runtime doesn't have; requests to them never reach it. */
const DOMAINS = new Set(['DOM', 'CSS', 'Overlay', 'DOMDebugger', 'DOMSnapshot', 'Animation', 'LayerTree', 'Accessibility']);
/** Ids of the handler's own requests to the app: far above the frontend's. */
const FIRST_ID = 1_000_000_000;

/**
 * @param {{ device: { sendMessage(message: unknown): void }, debugger: { sendMessage(message: unknown): void } }} connection
 */
function createElementsHandler({ device, debugger: frontend }) {
  let nextId = FIRST_ID;
  /** @type {Map<number, { resolve(value: any): void, reject(error: Error): void }>} */
  const pending = new Map();
  let bound = false;

  /** Sends `method` to the app and resolves with its result. */
  function request(/** @type {string} */ method, /** @type {object} */ params) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      device.sendMessage({ id, method, params });
    });
  }

  /** Calls `__SOLID_NATIVE_DEVTOOLS__[fn](...args)` in the app; its value, or a remote object with `byValue: false`. */
  async function call(/** @type {string} */ fn, /** @type {unknown[]} */ args, byValue = true) {
    const expression = `${API} ? ${API}.${fn}(${args.map((a) => JSON.stringify(a)).join(', ')}) : undefined`;
    const result = await request('Runtime.evaluate', {
      expression,
      returnByValue: byValue,
      ...(byValue ? {} : { objectGroup: 'solid-native-devtools' }),
      silent: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return byValue ? result.result.value : result.result;
  }

  const nodeIdOf = (/** @type {any} */ p) => p.nodeId ?? p.backendNodeId;

  /** @returns {Promise<object>} */
  async function handle(/** @type {string} */ method, /** @type {any} */ p) {
    switch (method) {
      case 'DOM.enable':
        if (!bound) {
          bound = true;
          await request('Runtime.addBinding', { name: BINDING });
        }
        return {};
      case 'DOM.getDocument':
        return { root: await call('document', [p.depth ?? 2]) };
      case 'DOM.requestChildNodes': {
        const nodes = await call('children', [p.nodeId, p.depth ?? 1]);
        frontend.sendMessage({ method: 'DOM.setChildNodes', params: { parentId: p.nodeId, nodes } });
        return {};
      }
      case 'DOM.describeNode':
        return { node: await call('describe', [nodeIdOf(p), p.depth ?? 0]) };
      case 'DOM.resolveNode':
        return { object: await call('node', [nodeIdOf(p)], false) };
      case 'DOM.pushNodesByBackendIdsToFrontend':
        return { nodeIds: await call('push', [p.backendNodeIds]) };
      case 'DOM.getNodeForLocation': {
        const id = await call('nodeAt', [p.x, p.y]);
        return { backendNodeId: id, nodeId: id };
      }
      case 'DOM.setAttributeValue':
        await call('setAttribute', [p.nodeId, p.name, p.value]);
        return {};
      case 'DOM.setAttributesAsText': {
        // The tab's attribute editor sends `name="value"`; one attribute at a time.
        const match = /^\s*([^\s=]+)\s*=\s*"([\s\S]*)"\s*$/.exec(p.text ?? '');
        if (match) await call('setAttribute', [p.nodeId, match[1], match[2]]);
        return {};
      }
      case 'DOM.getBoxModel': {
        const rect = await call('layout', [nodeIdOf(p)]);
        if (!rect) throw new Error('No layout for this node');
        const [x, y, w, h] = rect;
        const quad = [x, y, x + w, y, x + w, y + h, x, y + h];
        return { model: { content: quad, padding: quad, border: quad, margin: quad, width: w, height: h } };
      }
      case 'DOM.getContentQuads': {
        const rect = await call('layout', [nodeIdOf(p)]);
        if (!rect) return { quads: [] };
        const [x, y, w, h] = rect;
        return { quads: [[x, y, x + w, y, x + w, y + h, x, y + h]] };
      }
      case 'Overlay.highlightNode':
        await call('highlight', [nodeIdOf(p) ?? null]);
        return {};
      case 'Overlay.setInspectMode':
        await call('inspect', [p.mode !== 'none']);
        return {};
      case 'Overlay.hideHighlight':
        await call('highlight', [null]);
        return {};
      case 'CSS.getMatchedStylesForNode':
      case 'CSS.getInlineStylesForNode': {
        const style = await call('style', [p.nodeId]);
        const inlineStyle = { cssProperties: style.map(([name, value]) => ({ name, value })), shorthandEntries: [] };
        return method === 'CSS.getInlineStylesForNode' ? { inlineStyle } : { inlineStyle, matchedCSSRules: [], inherited: [], pseudoElements: [], cssKeyframesRules: [] };
      }
      case 'CSS.getComputedStyleForNode': {
        const [style, rect] = await Promise.all([call('style', [p.nodeId]), call('layout', [p.nodeId])]);
        const computed = style.map(([name, value]) => ({ name, value }));
        if (rect) for (const [i, name] of ['x', 'y', 'width', 'height'].entries()) computed.push({ name: `layout.${name}`, value: `${rect[i]}` });
        return { computedStyle: computed };
      }
      case 'CSS.getPlatformFontsForNode':
        return { fonts: [] };
      case 'DOMDebugger.getEventListeners':
        return { listeners: [] };
      default:
        // Everything else in these domains (enable calls, settings): accept it.
        return {};
    }
  }

  return {
    /** @param {any} message */
    handleDebuggerMessage(message) {
      const method = message?.method;
      if (typeof method !== 'string' || !DOMAINS.has(method.slice(0, method.indexOf('.')))) return;
      handle(method, message.params ?? {}).then(
        (result) => frontend.sendMessage({ id: message.id, result }),
        (error) => frontend.sendMessage({ id: message.id, error: { code: -32000, message: String(error?.message ?? error) } }),
      );
      return true;
    },
    /** @param {any} message */
    handleDeviceMessage(message) {
      if (typeof message?.id === 'number' && pending.has(message.id)) {
        const { resolve, reject } = /** @type {any} */ (pending.get(message.id));
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
        return true;
      }
      if (message?.method === 'Runtime.bindingCalled' && message.params?.name === BINDING) {
        for (const event of JSON.parse(message.params.payload)) frontend.sendMessage(event);
        return true;
      }
    },
  };
}

/** RN's DevTools page, with the Elements panel registered before the app starts. */
function elementsFrontendHtml(/** @type {string} */ frontendDir) {
  const html = fs.readFileSync(path.join(frontendDir, 'rn_fusebox.html'), 'utf8');
  const entry = '<script type="module" src="./entrypoints/rn_fusebox/rn_fusebox.js"></script>';
  if (!html.includes(entry)) return html;
  return html.replace(entry, `<script type="module" src="./panels/elements/elements-meta.js"></script>\n${entry}`);
}

/** Wraps a createDevMiddleware: the handler (composed with any the caller passes), and the page. */
function wrapCreateDevMiddleware(/** @type {any} */ original) {
  if (original.__solidNative) return original;
  /** @param {any} options */
  const wrapped = function createDevMiddleware(options = {}) {
    const theirs = options.unstable_customInspectorMessageHandler;
    const result = original({
      ...options,
      /** @param {any} connection */
      unstable_customInspectorMessageHandler(connection) {
        const mine = createElementsHandler(connection);
        const other = theirs?.(connection);
        if (!other) return mine;
        return {
          handleDebuggerMessage: (/** @type {any} */ m) => mine.handleDebuggerMessage(m) ?? other.handleDebuggerMessage(m),
          handleDeviceMessage: (/** @type {any} */ m) => mine.handleDeviceMessage(m) ?? other.handleDeviceMessage(m),
        };
      },
    });
    // The same files the middleware serves: RN's frontend, resolved from the middleware.
    const frontendDir = require(require.resolve('@react-native/debugger-frontend', { paths: [original.__dir] }));
    const middleware = result.middleware;
    /** @type {(req: any, res: any, next: any) => void} */
    const withPage = (req, res, next) => {
      const url = req.url ?? '';
      if (url.split('?')[0] === '/debugger-frontend/rn_fusebox.html') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(elementsFrontendHtml(frontendDir));
        return;
      }
      middleware(req, res, next);
    };
    return { ...result, middleware: withPage };
  };
  wrapped.__solidNative = true;
  return wrapped;
}

/**
 * Wraps `createDevMiddleware` in every copy of @react-native/dev-middleware the dev server can
 * load: RN's CLI's (through @react-native/community-cli-plugin) and Expo's CLI's.
 */
function installDevtools(/** @type {string} */ projectRoot) {
  const from = [
    ['@react-native/community-cli-plugin/package.json', [projectRoot, safeDir('react-native/package.json', projectRoot)]],
    ['@expo/cli/package.json', [projectRoot, safeDir('expo/package.json', projectRoot)]],
  ];
  const seen = new Set();
  for (const [pkg, paths] of from) {
    const owner = safeDir(pkg, ...paths.filter(Boolean));
    if (!owner) continue;
    const dir = safeDir('@react-native/dev-middleware/package.json', owner);
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    // By file path: the package's `exports` only has its index, whose getter reads this
    // module's `default` on every access.
    const mod = require(path.join(dir, 'dist', 'createDevMiddleware.js'));
    const original = mod.default;
    if (typeof original !== 'function') continue;
    original.__dir = dir;
    mod.default = wrapCreateDevMiddleware(original);
  }
}

/** The directory of `pkgJson` resolved from `paths`, or null. */
function safeDir(/** @type {string} */ pkgJson, /** @type {(string | null)[]} */ ...paths) {
  try {
    return path.dirname(require.resolve(pkgJson, { paths: /** @type {string[]} */ (paths.filter(Boolean)) }));
  } catch {
    return null;
  }
}

module.exports = { installDevtools, createElementsHandler, elementsFrontendHtml, wrapCreateDevMiddleware };
