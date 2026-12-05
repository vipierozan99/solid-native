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

  /** Properties unticked in the Styles pane, by node: shown, but not in the app's style. */
  /** @type {Map<number, [string, string][]>} */
  const disabled = new Map();

  /**
   * The view's style as the inline style of an element: kebab-case names, so the pane's
   * completion, swatches and box diagram know them, and a style sheet id and source ranges,
   * which make it editable (`CSS.setStyleTexts`).
   */
  async function inlineStyleOf(/** @type {number} */ id) {
    /** @type {[string, string][]} */
    const style = await call('style', [id]);
    // Shorthands first: in RN `borderBottomWidth` beats `borderWidth` wherever each is, but the
    // pane strikes out whichever comes first, as CSS's cascade would.
    const on = style.map(([name, value]) => [kebab(name), value]).sort(([a], [b]) => breadth(b) - breadth(a));
    const off = (disabled.get(id) ?? []).filter(([name]) => !on.some(([n]) => n === name));
    let cssText = '';
    const cssProperties = [];
    for (const [entries, isOff] of /** @type {const} */ ([[on, false], [off, true]])) {
      for (const [name, value] of entries) {
        const decl = `${name}: ${value};`;
        const text = isOff ? `/* ${decl} */` : decl;
        const start = cssText.length + (cssText ? 1 : 0);
        cssText += (cssText ? ' ' : '') + text;
        cssProperties.push({ name, value, text, disabled: isOff, implicit: false, parsedOk: true, range: { startLine: 0, startColumn: start, endLine: 0, endColumn: start + text.length } });
      }
    }
    return {
      styleSheetId: `${SHEET}${id}`,
      cssProperties,
      shorthandEntries: [],
      cssText,
      range: { startLine: 0, startColumn: 0, endLine: 0, endColumn: cssText.length },
    };
  }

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
        const box = await call('box', [nodeIdOf(p)]);
        if (!box) throw new Error('No layout for this node');
        const [x, y, w, h] = box.rect;
        const border = [x, y, w, h];
        const padding = inset(border, box.border);
        return {
          model: { margin: quad(inset(border, box.margin.map((/** @type {number} */ m) => -m))), border: quad(border), padding: quad(padding), content: quad(inset(padding, box.padding)), width: w, height: h },
        };
      }
      case 'DOM.setInspectedNode':
        await call('inspected', [p.nodeId]);
        return {};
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
        const inlineStyle = await inlineStyleOf(p.nodeId);
        return method === 'CSS.getInlineStylesForNode' ? { inlineStyle } : { inlineStyle, matchedCSSRules: [], inherited: [], pseudoElements: [], cssKeyframesRules: [] };
      }
      case 'CSS.setStyleTexts': {
        // The Styles pane sends the inline style's whole new text; a property unticked there
        // comes as a comment, which the app doesn't get and the pane keeps showing.
        const styles = [];
        for (const edit of p.edits ?? []) {
          const id = nodeOfSheet(edit.styleSheetId);
          if (id === null) throw new Error(`Not an editable style: ${edit.styleSheetId}`);
          /** @type {[string, string][]} */
          const off = [];
          const text = String(edit.text).replace(/\/\*([\s\S]*?)\*\//g, (_, inner) => {
            off.push(...declarations(inner));
            return '';
          });
          const on = declarations(text);
          disabled.set(id, off.filter(([name]) => !on.some(([n]) => n === name)));
          await call('setStyle', [id, on.map(([name, value]) => [camel(name), value])]);
          styles.push(await inlineStyleOf(id));
        }
        return { styles };
      }
      case 'CSS.getComputedStyleForNode': {
        const [style, box] = await Promise.all([call('style', [p.nodeId]), call('box', [p.nodeId])]);
        /** @type {Map<string, string>} */
        const computed = new Map(style.map(([name, value]) => [kebab(name), value]));
        computed.set('display', computed.get('display') ?? 'flex');
        computed.set('position', computed.get('position') ?? 'relative');
        if (box) {
          // What the Computed pane's box diagram reads. Yoga's sizes are border-box.
          const [x, y, w, h] = box.rect;
          computed.set('box-sizing', 'border-box');
          computed.set('width', `${w}px`);
          computed.set('height', `${h}px`);
          for (const [i, side] of ['top', 'right', 'bottom', 'left'].entries()) {
            computed.set(`margin-${side}`, `${box.margin[i]}px`);
            computed.set(`padding-${side}`, `${box.padding[i]}px`);
            computed.set(`border-${side}-width`, `${box.border[i]}px`);
          }
          computed.set('layout.x', `${x}`);
          computed.set('layout.y', `${y}`);
        }
        return { computedStyle: [...computed].map(([name, value]) => ({ name, value })) };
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

/** Style sheet ids of views' styles: this and the node id. */
const SHEET = 'solid-native-style:';
const nodeOfSheet = (/** @type {unknown} */ sheet) => {
  const id = typeof sheet === 'string' && sheet.startsWith(SHEET) ? Number(sheet.slice(SHEET.length)) : NaN;
  return Number.isInteger(id) ? id : null;
};

/** How many edges or corners a style key sets: `margin` 4, `margin-vertical` 2, `margin-top` 1, `flex` 0. */
function breadth(/** @type {string} */ name) {
  if (/^(margin|padding|inset|border(-width|-color|-radius|-style)?)$/.test(name)) return 4;
  if (/-(vertical|horizontal|block|inline)$/.test(name)) return 2;
  if (/^(margin|padding|border)-/.test(name) || /^(top|right|bottom|left|start|end)$/.test(name)) return 1;
  return 0;
}

const kebab = (/** @type {string} */ name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const camel = (/** @type {string} */ name) => name.trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/**
 * `a: 1; b: x` → `[["a", "1"], ["b", "x"]]`. Splits on `;` outside brackets and quotes, so
 * a JSON value (a transform) keeps its own.
 * @returns {[string, string][]}
 */
function declarations(/** @type {string} */ text) {
  /** @type {[string, string][]} */
  const out = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  const take = (/** @type {number} */ end) => {
    const part = text.slice(start, end);
    const colon = part.indexOf(':');
    const name = colon < 0 ? '' : part.slice(0, colon).trim();
    if (name) out.push([name, part.slice(colon + 1).trim()]);
    start = end + 1;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{' || c === '(') depth++;
    else if (c === ']' || c === '}' || c === ')') depth--;
    else if (c === ';' && depth === 0) take(i);
  }
  take(text.length);
  return out;
}

/** [x, y, w, h] grown inward by [top, right, bottom, left]. */
const inset = (/** @type {number[]} */ [x, y, w, h], /** @type {number[]} */ [t, r, b, l]) => [x + l, y + t, Math.max(0, w - l - r), Math.max(0, h - t - b)];
const quad = (/** @type {number[]} */ [x, y, w, h]) => [x, y, x + w, y, x + w, y + h, x, y + h];

/** Where the page loads devtools-page.js from: beside the frontend's files, which it imports. */
const PAGE_SCRIPT = '/debugger-frontend/solid-native/devtools-page.js';

/**
 * RN's DevTools page, with the Elements panel registered before the app starts, and
 * devtools-page.js after it (which hides React DevTools' tabs). The page's CSP allows only
 * scripts from the server, hence a file and not an inline script.
 */
function elementsFrontendHtml(/** @type {string} */ frontendDir) {
  const html = fs.readFileSync(path.join(frontendDir, 'rn_fusebox.html'), 'utf8');
  const entry = '<script type="module" src="./entrypoints/rn_fusebox/rn_fusebox.js"></script>';
  if (!html.includes(entry)) return html;
  return html.replace(
    entry,
    `<script type="module" src="./panels/elements/elements-meta.js"></script>\n${entry}\n<script type="module" src=".${PAGE_SCRIPT.slice('/debugger-frontend'.length)}"></script>`,
  );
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
      if (url.split('?')[0] === PAGE_SCRIPT) {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.end(fs.readFileSync(path.join(__dirname, 'devtools-page.js'), 'utf8'));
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
