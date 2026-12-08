// @ts-check

/**
 * Makes styles from a `StyleSheet.create` sheet static for Solid's JSX compiler (docs/styling.md,
 * "Static styles"). Solid can't tell that `styles.box` never changes: a member
 * expression may read a store. So `style={styles.box}` becomes a getter, and the component makes
 * an effect for it that never runs again, about 5 µs an element on the emulator.
 *
 * The compiler takes a bare identifier as static, so the plugin moves the expression to a
 * module-level `const` right after the sheet, and the attribute names that:
 *
 *   const styles = StyleSheet.create({ row: {...} });
 *   const _styles_row = styles.row;            // added
 *   <View style={_styles_row} />               // was style={styles.row}
 *
 * Solid's `/*@static*\/` marker would say the same, but its compiler drops markers inside nested
 * JSX it hasn't compiled yet (a `<For>`'s row), which is where most styles are.
 *
 * In a mixed expression (`[styles.card, { opacity: x }]`, `{ ...styles.card, opacity: x }`), each
 * sheet member is moved on its own; whether Solid still makes an effect is then up to the rest.
 *
 * Only what can't change is moved: a member of a module-level `const` assigned once, from
 * `StyleSheet.create(...)` with `StyleSheet` imported from @vipierozan99/solid-native-core (`create` freezes
 * its styles in dev), and arrays made only of such members (with `null`, `false`, `undefined`).
 * A sheet imported from another module isn't seen: Babel compiles one file at a time.
 *
 * Runs before Solid's plugin (listed first): both work in `Program`, in plugin order.
 *
 * @param {{ types: typeof import('@babel/types') }} babel
 * @returns {import('@babel/core').PluginObj}
 */
module.exports = function staticStyles({ types: t }) {
  return {
    name: 'solid-native-static-styles',
    visitor: {
      Program(program) {
        const sheets = findSheets(program, t);
        if (sheets.size === 0) return;
        /** @type {Map<string, import('@babel/types').Identifier>} one const per expression */
        const hoisted = new Map();
        /**
         * A module-level const holding `expression` (one per source text), after the last sheet it reads.
         * @param {import('@babel/traverse').NodePath} expression
         * @param {Set<import('@babel/traverse').Binding>} used
         */
        const hoist = (expression, used) => {
          const key = expression.toString();
          let id = hoisted.get(key);
          if (!id) {
            id = program.scope.generateUidIdentifier(key.replace(/\W+/g, '_'));
            hoisted.set(key, id);
            // After the last sheet it reads, so it's defined before anything can read it.
            const last = [...used].map((binding) => topStatement(binding.path)).sort((a, b) => Number(b.key) - Number(a.key))[0];
            last.insertAfter(t.variableDeclaration('const', [t.variableDeclarator(t.cloneNode(id), t.cloneNode(/** @type {any} */ (expression.node), true))]));
          }
          expression.replaceWith(t.cloneNode(id));
        };
        program.traverse({
          JSXAttribute(attribute) {
            const value = attribute.get('value');
            if (!value.isJSXExpressionContainer()) return;
            const expression = value.get('expression');
            if (expression.isJSXEmptyExpression()) return;
            const used = staticSheets(expression, sheets, t);
            if (used) return hoist(expression, used);
            // Mixed with something else (`[styles.card, { opacity: x }]`, `{ ...styles.card, opacity: x }`):
            // name each sheet member, so the rest alone decides whether Solid makes an effect.
            expression.traverse({
              MemberExpression(member) {
                if (isAssigned(member)) return;
                const inner = staticSheets(member, sheets, t);
                if (inner) {
                  hoist(member, inner);
                  member.skip();
                }
              },
            });
          },
        });
      },
    },
  };
};

/**
 * The bindings of `const x = StyleSheet.create(...)` at the module's top level, never reassigned.
 * @param {import('@babel/traverse').NodePath<import('@babel/types').Program>} program
 * @param {typeof import('@babel/types')} t
 */
function findSheets(program, t) {
  /** @type {Set<import('@babel/traverse').Binding>} */
  const sheets = new Set();
  for (const statement of program.get('body')) {
    const declaration = statement.isExportNamedDeclaration() ? statement.get('declaration') : statement;
    if (!declaration.isVariableDeclaration({ kind: 'const' })) continue;
    for (const declarator of declaration.get('declarations')) {
      const id = declarator.node.id;
      const init = declarator.get('init');
      if (!t.isIdentifier(id) || !init.isCallExpression()) continue;
      const callee = init.get('callee');
      if (!callee.isMemberExpression() || callee.node.computed || !t.isIdentifier(callee.node.property, { name: 'create' })) continue;
      const object = callee.get('object');
      if (!object.isIdentifier() || !isCoreStyleSheet(object, t)) continue;
      const binding = program.scope.getBinding(id.name);
      if (binding && binding.constantViolations.length === 0) sheets.add(binding);
    }
  }
  return sheets;
}

/**
 * @param {import('@babel/traverse').NodePath<import('@babel/types').Identifier>} identifier
 * @param {typeof import('@babel/types')} t
 */
function isCoreStyleSheet(identifier, t) {
  const binding = identifier.scope.getBinding(identifier.node.name);
  if (!binding || binding.kind !== 'module' || !binding.path.isImportSpecifier()) return false;
  const imported = binding.path.node.imported;
  const name = t.isIdentifier(imported) ? imported.name : imported.value;
  const source = /** @type {import('@babel/types').ImportDeclaration} */ (binding.path.parent).source.value;
  return name === 'StyleSheet' && source === '@vipierozan99/solid-native-core';
}

/**
 * The sheets `path` reads if it's `sheet.key`, `sheet["key"]`, or an array of those (nested, with
 * `null`, `false`, `undefined`), else undefined.
 * @param {import('@babel/traverse').NodePath} path
 * @param {Set<import('@babel/traverse').Binding>} sheets
 * @param {typeof import('@babel/types')} t
 * @returns {Set<import('@babel/traverse').Binding> | undefined}
 */
function staticSheets(path, sheets, t) {
  if (path.isMemberExpression()) {
    const { computed, property } = path.node;
    if (computed && !t.isStringLiteral(property)) return undefined;
    const object = path.get('object');
    if (!object.isIdentifier()) return undefined;
    const binding = object.scope.getBinding(object.node.name);
    return binding && sheets.has(binding) ? new Set([binding]) : undefined;
  }
  if (path.isArrayExpression()) {
    /** @type {Set<import('@babel/traverse').Binding>} */
    const used = new Set();
    for (const element of path.get('elements')) {
      if (element.node === null || isEmpty(element, t)) continue;
      const inner = staticSheets(element, sheets, t);
      if (!inner) return undefined;
      for (const binding of inner) used.add(binding);
    }
    return used.size > 0 ? used : undefined;
  }
  return undefined;
}

/**
 * @param {import('@babel/traverse').NodePath} path
 * @param {typeof import('@babel/types')} t
 */
function isEmpty(path, t) {
  return path.isNullLiteral() || path.isBooleanLiteral({ value: false }) || (path.isIdentifier({ name: 'undefined' }) && !path.scope.hasBinding('undefined'));
}

/**
 * Whether `path` is written to (`styles.a = x`, `styles.a.b++`), not only read.
 * @param {import('@babel/traverse').NodePath} path
 */
function isAssigned(path) {
  const parent = path.parentPath;
  if (!parent) return false;
  return (parent.isAssignmentExpression() && parent.node.left === path.node) || parent.isUpdateExpression() || (parent.isUnaryExpression({ operator: 'delete' }));
}

/**
 * The program's statement that holds `path` (a declarator: its declaration, or the export around it).
 * @param {import('@babel/traverse').NodePath} path
 */
function topStatement(path) {
  let current = path;
  while (current.parentPath && !current.parentPath.isProgram()) current = current.parentPath;
  return current;
}
