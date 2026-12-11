// @ts-check
const fs = require('node:fs');
const path = require('node:path');

/** Package dir → whether it's one of Solid Native's: their internals aren't the app's state. */
const solidNativePackages = new Map();

/** A source file of a Solid Native package (`<package>/src/…`), installed or linked. @param {string} file */
function isSolidNativeSource(file) {
  for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    let ours = solidNativePackages.get(dir);
    if (ours === undefined) {
      try {
        const name = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name;
        ours = typeof name === 'string' && name.startsWith('@vipierozan99/solid-native-');
      } catch {
        ours = null;
      }
      solidNativePackages.set(dir, ours);
    }
    if (ours !== null) return ours && path.relative(dir, file).split(path.sep)[0] === 'src';
  }
  return false;
}

/**
 * Dev: reactive primitives get the name of the variable they're assigned to, and their source
 * location: `const [count, setCount] = createSignal(0)` →
 * `createSignal(0, { name: "count", loc: "src/App.tsx:3:29" })`. Solid's dev build labels graph
 * nodes with them, which the test agent's `state()` and the devtools read.
 *
 * The same rules as `transformSourceNames` in `@solidjs/compiler` (what `@solidjs/vite-plugin`
 * runs), so names match a Solid web app's:
 * - The name comes from the variable (an array pattern's first element), an object literal's
 *   property key or a class field. A call anywhere else is left alone.
 * - Inside a non-component function the name is prefixed with that function's:
 *   `createTodos.filter`. The nearest named function counts; a component (PascalCase) adds no
 *   prefix, and an anonymous callback defers to the function around it.
 * - Only calls to imports from `solid-js` or `@solidjs/signals`. An explicit `name` or `loc`
 *   is kept; a spread or non-literal options argument means the call is left alone.
 *
 * Stores keep their name only when Solid's attribution engine runs, and their setter isn't
 * reachable from the graph, so a named store's call is also handed to the test agent
 * (`__SOLID_NATIVE_STORE__`, the renderer's state-access.ts) with its name: `[todos, setTodos] =
 * _snStore(createStore(…, { name: "todos", loc }), "todos", loc)`. Without the agent it returns
 * the result as is.
 *
 * Runs on every module of the app, not just JSX ones: primitives live in `.ts` files as much as
 * in components. Solid Native's own sources are left alone: their internals would read as the
 * app's state. The location is relative to Babel's `cwd`, 1-based, like a stack trace.
 *
 * @param {{ types: typeof import('@babel/types') }} babel
 */
module.exports = function primitiveNames({ types: t }) {
  const SOURCES = new Set(['solid-js', '@solidjs/signals']);
  /** The options argument's index for each primitive. */
  const OPTIONS_AT = new Map([
    ['createSignal', 1],
    ['createMemo', 1],
    ['createOptimistic', 1],
    ['createStore', 1],
    ['createOptimisticStore', 1],
    ['createProjection', 2],
  ]);
  const STORES = new Set(['createStore', 'createOptimisticStore']);
  /** Primitives whose result holds a store: handed to the agent. */
  const STORE_RESULTS = new Set(['createStore', 'createOptimisticStore', 'createProjection']);
  // A store's second argument is its options only when it holds nothing but these: otherwise it
  // may be the seed of a derived store.
  const STORE_OPTION_KEYS = new Set(['shallow', 'name']);

  /** @typedef {import('@babel/traverse').NodePath} NodePath */
  /** @typedef {import('@babel/types').Node} Node */

  /** A property or method key as text, when it's written as a name or a string. @param {Node} key @param {boolean} computed */
  function keyText(key, computed) {
    if (t.isStringLiteral(key)) return key.value;
    if (!computed && t.isIdentifier(key)) return key.name;
    return null;
  }

  /** The Solid primitive a call's callee resolves to, through its import. @param {NodePath} callee */
  function primitive(callee) {
    if (callee.isIdentifier()) {
      const binding = callee.scope.getBinding(callee.node.name);
      const spec = binding?.path;
      if (!spec?.isImportSpecifier() || !isSolidImport(spec.parentPath)) return null;
      const imported = spec.node.imported;
      const name = t.isIdentifier(imported) ? imported.name : imported.value;
      return OPTIONS_AT.has(name) ? name : null;
    }
    if (callee.isMemberExpression() && !callee.node.computed && t.isIdentifier(callee.node.object) && t.isIdentifier(callee.node.property)) {
      const binding = callee.scope.getBinding(callee.node.object.name);
      const spec = binding?.path;
      if (!spec?.isImportNamespaceSpecifier() || !isSolidImport(spec.parentPath)) return null;
      const name = callee.node.property.name;
      return OPTIONS_AT.has(name) ? name : null;
    }
    return null;
  }

  /** @param {NodePath | null} declaration */
  function isSolidImport(declaration) {
    return !!declaration?.isImportDeclaration() && declaration.node.importKind !== 'type' && SOURCES.has(declaration.node.source.value);
  }

  /**
   * The name the call is assigned to, through `as`, `satisfies` and `!`.
   * @param {NodePath} call
   */
  function bindingName(call) {
    /** @type {NodePath} */
    let child = call;
    let parent = call.parentPath;
    while (parent && (parent.isTSAsExpression() || parent.isTSSatisfiesExpression() || parent.isTSNonNullExpression() || parent.isParenthesizedExpression())) {
      child = parent;
      parent = parent.parentPath;
    }
    if (!parent) return null;
    const node = parent.node;
    if (t.isVariableDeclarator(node) && node.init === child.node) {
      if (t.isIdentifier(node.id)) return node.id.name;
      if (t.isArrayPattern(node.id)) {
        const first = node.id.elements[0];
        return t.isIdentifier(first) ? first.name : null;
      }
      return null;
    }
    if (t.isObjectProperty(node) && node.value === child.node) return keyText(node.key, node.computed);
    if (t.isClassProperty(node) && node.value === child.node) return keyText(node.key, node.computed);
    return null;
  }

  /** A function's own name, or the one it's given by what it's assigned to. @param {NodePath} fn */
  function functionName(fn) {
    const node = fn.node;
    if ((t.isFunctionDeclaration(node) || t.isFunctionExpression(node)) && node.id) return node.id.name;
    if (t.isObjectMethod(node) || t.isClassMethod(node)) return keyText(node.key, node.computed);
    const parent = fn.parent;
    if (t.isVariableDeclarator(parent) && parent.init === node && t.isIdentifier(parent.id)) return parent.id.name;
    if (t.isObjectProperty(parent) && parent.value === node) return keyText(parent.key, parent.computed);
    return null;
  }

  /** The prefix from the nearest named function around the call, if it isn't a component. @param {NodePath} call */
  function prefix(call) {
    for (let fn = call.getFunctionParent(); fn; fn = fn.parentPath?.getFunctionParent() ?? null) {
      const name = functionName(fn);
      if (name) return /^[A-Z]/.test(name) ? null : name;
    }
    return null;
  }

  /** @param {import('@babel/types').ObjectExpression} object @param {string} key */
  function hasKey(object, key) {
    return object.properties.some((p) => (t.isObjectProperty(p) || t.isObjectMethod(p)) && keyText(p.key, p.computed) === key);
  }

  /** An options key's value, when it's a string literal. @param {import('@babel/types').ObjectExpression} object @param {string} key */
  function literal(object, key) {
    for (const p of object.properties) {
      if (t.isObjectProperty(p) && keyText(p.key, p.computed) === key) return t.isStringLiteral(p.value) ? p.value.value : null;
    }
    return null;
  }

  return {
    name: 'solid-native-primitive-names',
    visitor: {
      Program: {
        // Before the other plugins, so locations are the source's.
        enter(program, state) {
          const imports = program.node.body.some((s) => t.isImportDeclaration(s) && SOURCES.has(s.source.value));
          if (!imports) return;
          const file = /** @type {{ filename?: string, cwd?: string }} */ (state.file.opts);
          if (file.filename && isSolidNativeSource(file.filename)) return;
          const relative = file.filename ? path.relative(file.cwd ?? process.cwd(), file.filename).split(path.sep).join('/') : null;
          /** @type {import('@babel/types').Identifier | null} */
          let helper = null;
          program.traverse({
            CallExpression(call) {
              const kind = primitive(call.get('callee'));
              if (!kind) return;
              const name = bindingName(call);
              if (!name) return;
              const args = call.node.arguments;
              if (args.some((a) => t.isSpreadElement(a) || t.isArgumentPlaceholder(a))) return;
              const at = /** @type {number} */ (OPTIONS_AT.get(kind));
              if (args.length > at + 1) return;
              /** @type {import('@babel/types').ObjectExpression} */
              let options;
              if (args.length === at + 1) {
                const given = args[at];
                if (!t.isObjectExpression(given) || given.properties.some((p) => t.isSpreadElement(p))) return;
                if (STORES.has(kind) && (given.properties.length === 0 || !given.properties.every((p) => t.isObjectProperty(p) && STORE_OPTION_KEYS.has(keyText(p.key, p.computed) ?? '')))) return;
                options = given;
              } else {
                while (args.length < at) args.push(t.unaryExpression('void', t.numericLiteral(0)));
                options = t.objectExpression([]);
                args.push(options);
              }
              const before = prefix(call);
              if (!hasKey(options, 'name')) options.properties.push(t.objectProperty(t.identifier('name'), t.stringLiteral(before ? `${before}.${name}` : name)));
              const start = call.node.loc?.start;
              if (relative && start && !hasKey(options, 'loc')) options.properties.push(t.objectProperty(t.identifier('loc'), t.stringLiteral(`${relative}:${start.line}:${start.column + 1}`)));
              if (!STORE_RESULTS.has(kind)) return;
              const given = literal(options, 'name');
              if (given === null) return;
              helper ??= program.scope.generateUidIdentifier('snStore');
              const loc = literal(options, 'loc');
              call.replaceWith(t.callExpression(t.cloneNode(helper), [call.node, t.stringLiteral(given), ...(loc === null ? [] : [t.stringLiteral(loc)])]));
              call.skip();
            },
          });
          if (helper) {
            // function _snStore(s, n, l) { var r = globalThis.__SOLID_NATIVE_STORE__; return r ? r(s, n, l) : s; }
            const [s, n, l, r] = ['s', 'n', 'l', 'r'].map((x) => t.identifier(x));
            program.unshiftContainer(
              'body',
              t.functionDeclaration(
                helper,
                [s, n, l],
                t.blockStatement([
                  t.variableDeclaration('var', [t.variableDeclarator(r, t.memberExpression(t.identifier('globalThis'), t.identifier('__SOLID_NATIVE_STORE__')))]),
                  t.returnStatement(t.conditionalExpression(r, t.callExpression(r, [s, n, l]), s)),
                ]),
              ),
            );
          }
        },
      },
    },
  };
};
