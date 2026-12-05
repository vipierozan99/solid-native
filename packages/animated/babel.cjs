// @solid-native/animated's Babel plugin (architecture §9.3). List it before
// `react-native-worklets/plugin`:
//
//   plugins: ['@solid-native/animated/babel', 'react-native-worklets/plugin']
//
// - Makes a function literal passed to `createUIMemo` a worklet (adds the 'worklet' directive).
// - Fails the build when a worklet reads a JS signal: a binding made by one of Solid's reactive
//   primitives (`createSignal`, `createMemo`, `createStore`, ...) in an enclosing scope. On the
//   UI runtime it would be a call back to JS, which can't run there. Passing one to
//   `scheduleOnRN` / `runOnJS` is fine: that's how a worklet calls JS.
//
// It sees bindings, not values: a signal reached through props or another function isn't
// caught.
"use strict";

const SOLID_PRIMITIVES = new Set([
  "createSignal",
  "createMemo",
  "createStore",
  "createProjection",
  "createOptimistic",
  "createOptimisticStore",
  "createDeferred",
]);
const CALLS_TO_JS = new Set(["scheduleOnRN", "runOnJS", "runOnRN", "runOnRNSync"]);

module.exports = function solidNativeAnimated({ types: t }) {
  /** The imported name if `callee` refers to an import from one of `sources`, else null. */
  function importedName(path, callee, sources) {
    if (!t.isIdentifier(callee)) return null;
    const binding = path.scope.getBinding(callee.name);
    if (!binding || binding.kind !== "module") return null;
    const specifier = binding.path.node;
    const declaration = binding.path.parent;
    if (!t.isImportSpecifier(specifier) || !sources.includes(declaration.source.value)) return null;
    return t.isIdentifier(specifier.imported) ? specifier.imported.name : specifier.imported.value;
  }

  function isWorklet(fn) {
    const body = fn.node.body;
    return t.isBlockStatement(body) && body.directives.some((d) => d.value.value === "worklet");
  }

  /** The Solid primitive that made `binding`, if any: `const x = createMemo(...)`, `const [a, b] = createSignal(...)`. */
  function primitiveOf(binding) {
    if (!binding.path.isVariableDeclarator()) return null;
    const init = binding.path.node.init;
    if (!t.isCallExpression(init)) return null;
    const name = importedName(binding.path, init.callee, ["solid-js"]);
    return name && SOLID_PRIMITIVES.has(name) ? name : null;
  }

  function checkWorklet(fn) {
    fn.traverse({
      ReferencedIdentifier(ref) {
        const name = ref.node.name;
        const binding = ref.scope.getBinding(name);
        // Only what the worklet captures: bindings declared outside it.
        if (!binding || fn.scope.hasOwnBinding(name) || isInside(binding.path, fn)) return;
        const primitive = primitiveOf(binding);
        if (!primitive) return;
        const call = ref.parentPath;
        if (call.isCallExpression() && call.node.callee !== ref.node && CALLS_TO_JS.has(calleeName(call.node.callee))) return;
        throw ref.buildCodeFrameError(
          `"${name}" comes from ${primitive} (solid-js), and this worklet runs on the UI thread, where JS ` +
            `signals don't exist. Mirror it into a UI value outside the worklet (toUI(() => ...) from ` +
            `@solid-native/animated) and read that, or call JS with scheduleOnRN(fn, ...args).`,
        );
      },
    });
  }

  function isInside(path, ancestor) {
    return path.findParent((p) => p === ancestor) !== null;
  }

  function calleeName(callee) {
    if (t.isIdentifier(callee)) return callee.name;
    if (t.isMemberExpression(callee) && t.isIdentifier(callee.property)) return callee.property.name;
    return "";
  }

  return {
    name: "@solid-native/animated",
    visitor: {
      Program: {
        // All in one traversal on entry, before the worklets plugin rewrites worklets.
        enter(program) {
          program.traverse({
            CallExpression(call) {
              if (importedName(call, call.node.callee, ["@solid-native/animated"]) !== "createUIMemo") return;
              const fn = call.get("arguments.0");
              if (!fn || !(fn.isFunctionExpression() || fn.isArrowFunctionExpression())) return;
              if (!t.isBlockStatement(fn.node.body)) {
                fn.get("body").replaceWith(t.blockStatement([t.returnStatement(fn.node.body)]));
              }
              if (!isWorklet(fn)) fn.node.body.directives.unshift(t.directive(t.directiveLiteral("worklet")));
            },
          });
          program.traverse({
            Function(fn) {
              if (isWorklet(fn)) checkWorklet(fn);
            },
          });
        },
      },
    },
  };
};
