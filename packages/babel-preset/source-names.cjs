// @ts-check
const path = require('node:path');

/**
 * Dev: each component call gets the tag as written and where it's written, as Solid's DOM output
 * has them: `<Home />` → `createComponent(Home, props, "Home", "src/App.tsx:12:5")`. Solid's
 * dev build names the component's owner with them, and its diagnostics (and Solid Native's)
 * print the location (docs/diagnostics.md). `@solidjs/babel-plugin` emits them only for DOM and
 * SSR output (its `sourceNames`): universal output keeps a two-argument `createComponent`.
 *
 * Two steps around Solid's JSX transform, which replaces the elements:
 * - Program enter, before Solid's: each component element gets two attributes, `$$snName` and
 *   `$$snLoc`, which Solid compiles into its props literal.
 * - Program exit, after the JSX transform: those two properties come out of the props and
 *   become the call's third and fourth arguments.
 *
 * List it before `@solidjs/babel-plugin`. The location is relative to Babel's `cwd` (the
 * project root under Metro), with 1-based line and column, like a stack trace.
 *
 * @param {{ types: typeof import('@babel/types') }} babel
 */
module.exports = function sourceNames({ types: t }) {
  const NAME = '$$snName';
  const LOC = '$$snLoc';

  /** @param {import('@babel/types').JSXOpeningElement['name']} name */
  function tagName(name) {
    if (t.isJSXIdentifier(name)) return /^[A-Z]/.test(name.name) ? name.name : null;
    if (t.isJSXMemberExpression(name)) return memberText(name);
    return null;
  }

  /** `Ui.Button`, as written. @param {import('@babel/types').JSXMemberExpression | import('@babel/types').JSXIdentifier} name */
  function memberText(name) {
    return t.isJSXIdentifier(name) ? name.name : `${memberText(name.object)}.${name.property.name}`;
  }

  /** @param {import('@babel/types').ObjectExpression} object */
  function takeProperty(object, key) {
    const index = object.properties.findIndex((p) => t.isObjectProperty(p) && !p.computed && (t.isIdentifier(p.key, { name: key }) || t.isStringLiteral(p.key, { value: key })));
    if (index < 0) return null;
    const [property] = object.properties.splice(index, 1);
    return /** @type {import('@babel/types').ObjectProperty} */ (property).value;
  }

  return {
    name: 'solid-native-source-names',
    visitor: {
      Program: {
        enter(program, state) {
          const file = /** @type {{ filename?: string, cwd?: string }} */ (state.file.opts);
          const filename = file.filename;
          program.traverse({
            JSXOpeningElement(element) {
              const name = tagName(element.node.name);
              if (!name) return;
              const attributes = [t.jsxAttribute(t.jsxIdentifier(NAME), t.stringLiteral(name))];
              const start = element.node.loc?.start;
              if (filename && start) {
                const relative = path.relative(file.cwd ?? process.cwd(), filename).split(path.sep).join('/');
                attributes.push(t.jsxAttribute(t.jsxIdentifier(LOC), t.stringLiteral(`${relative}:${start.line}:${start.column + 1}`)));
              }
              // First, so they land in the first props literal when there are spreads.
              element.node.attributes.unshift(...attributes);
            },
          });
        },
        exit(program) {
          program.traverse({
            CallExpression(call) {
              const args = call.node.arguments;
              if (args.length !== 2) return;
              const props = args[1];
              // The props literal, or the first literal of mergeProps(...) when there are spreads.
              const object = t.isObjectExpression(props)
                ? props
                : t.isCallExpression(props)
                  ? /** @type {import('@babel/types').ObjectExpression | undefined} */ (props.arguments.find((a) => t.isObjectExpression(a)))
                  : undefined;
              if (!object) return;
              const name = takeProperty(object, NAME);
              if (!name) return;
              const loc = takeProperty(object, LOC);
              // A literal that only held them, before a spread: mergeProps({}, p) → mergeProps(p).
              if (object !== props && object.properties.length === 0 && t.isCallExpression(props) && props.arguments.length > 1) {
                props.arguments.splice(props.arguments.indexOf(object), 1);
              }
              args.push(name);
              if (loc) args.push(loc);
            },
          });
        },
      },
    },
  };
};
