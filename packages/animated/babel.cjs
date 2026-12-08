// @vipierozan99/solid-native-animated's Babel plugin (architecture §9.3). List it before
// `react-native-worklets/plugin`:
//
//   plugins: ['@vipierozan99/solid-native-animated/babel', 'react-native-worklets/plugin']
//
// - Makes functions worklets (adds the 'worklet' directive) where they can only be worklets:
//   passed to `createUIMemo`, `createUIEffect` or `runOnUISync`, the value of an `on<Event>UI` JSX prop, or the `format` prop of
//   @vipierozan99/solid-native-core's `TextInput`. A literal there, or a function this file declares and
//   names there (`const move = (e) => ...; <View onMoveUI={move} />`), also through `a ? f : g`
//   and `a && f`. `createUIMemo` counts when imported from "@vipierozan99/solid-native-animated", or, in
//   this package's own files, from its modules.
// - Fails the build when a worklet reads a JS signal: a binding made by one of Solid's reactive
//   primitives (`createSignal`, `createMemo`, `createStore`, ...) in an enclosing scope. On the
//   UI runtime it would be a call back to JS, which can't run there. Passing one to
//   `scheduleOnRN` / `runOnJS` is fine: that's how a worklet calls JS.
//
// It sees bindings, not values: a signal reached through props or another function isn't
// caught.
"use strict";

const path = require("node:path");

// This package's sources: its own files import createUIMemo from them by relative path.
const OWN_SOURCES = path.join(__dirname, "src") + path.sep;

const SOLID_PRIMITIVES = new Set([
  "createSignal",
  "createMemo",
  "createStore",
  "createProjection",
  "createOptimistic",
  "createOptimisticStore",
  "createDeferred",
]);
const TAKES_WORKLET = new Set(["createUIMemo", "createUIEffect", "runOnUISync"]);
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

  /**
   * Whether `callee` is createUIMemo or createUIEffect (they take a worklet): imported from the
   * package, or from its sources by a file inside them.
   */
  function isCreateUIMemo(call, callee, filename) {
    if (TAKES_WORKLET.has(importedName(call, callee, ["@vipierozan99/solid-native-animated"]))) return true;
    if (!filename || !filename.startsWith(OWN_SOURCES) || !t.isIdentifier(callee)) return false;
    const binding = call.scope.getBinding(callee.name);
    if (!binding || binding.kind !== "module" || !t.isImportSpecifier(binding.path.node)) return false;
    const source = binding.path.parent.source.value;
    if (!source.startsWith(".")) return false;
    const imported = binding.path.node.imported;
    const name = t.isIdentifier(imported) ? imported.name : imported.value;
    return TAKES_WORKLET.has(name) && path.resolve(path.dirname(filename), source).startsWith(OWN_SOURCES);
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
            `@vipierozan99/solid-native-animated) and read that, or call JS with scheduleOnRN(fn, ...args).`,
        );
      },
    });
  }

  /**
   * Makes what `value` gives a worklet: a function literal; a function this file declares under
   * that name (`const f = () => ...`, `function f() {}`), never reassigned; or either branch of
   * `a ? f : g` and `a && f`. Anything else (props, imports) is left to the runtime check.
   */
  function makeWorklet(value) {
    if (!value || !value.node) return;
    if (value.isConditionalExpression()) {
      makeWorklet(value.get("consequent"));
      makeWorklet(value.get("alternate"));
      return;
    }
    if (value.isLogicalExpression()) {
      makeWorklet(value.get("right"));
      return;
    }
    if (value.isIdentifier()) {
      const binding = value.scope.getBinding(value.node.name);
      if (!binding || !binding.constant) return;
      if (binding.path.isFunctionDeclaration()) markFunction(binding.path);
      else if (binding.path.isVariableDeclarator()) markFunction(binding.path.get("init"));
      return;
    }
    markFunction(value);
  }

  function markFunction(fn) {
    if (!fn || !fn.node || !(fn.isFunctionExpression() || fn.isArrowFunctionExpression() || fn.isFunctionDeclaration())) return;
    if (!t.isBlockStatement(fn.node.body)) {
      fn.get("body").replaceWith(t.blockStatement([t.returnStatement(fn.node.body)]));
    }
    if (!isWorklet(fn)) fn.node.body.directives.unshift(t.directive(t.directiveLiteral("worklet")));
  }

  /** Whether the attribute is on `<TextInput>` imported from @vipierozan99/solid-native-core. */
  function isCoreTextInput(attribute) {
    const element = attribute.parentPath.node.name;
    if (!t.isJSXIdentifier(element)) return false;
    return importedName(attribute, t.identifier(element.name), ["@vipierozan99/solid-native-core"]) === "TextInput";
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
    name: "@vipierozan99/solid-native-animated",
    visitor: {
      Program: {
        // All in one traversal on entry, before the worklets plugin rewrites worklets.
        enter(program, state) {
          const filename = state.filename;
          program.traverse({
            CallExpression(call) {
              if (!isCreateUIMemo(call, call.node.callee, filename)) return;
              makeWorklet(call.get("arguments.0"));
            },
            JSXAttribute(attribute) {
              const name = attribute.node.name;
              if (!t.isJSXIdentifier(name)) return;
              const uiEvent = /^on[A-Z]\w*UI$/.test(name.name);
              if (!uiEvent && !(name.name === "format" && isCoreTextInput(attribute))) return;
              const value = attribute.get("value");
              if (value.isJSXExpressionContainer()) makeWorklet(value.get("expression"));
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
