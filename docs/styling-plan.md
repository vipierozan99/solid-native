# Styling plan

Not built. Static styles for sheets imported from another file (docs/styling.md, "Static
styles", covers only sheets in the same file).

- Hoist into the component: `const _styles_row = styles.row` as the first statement of the
  function with the JSX. Module-level consts of an import break on circular imports.
- Decide which imports are sheets by convention (imports from `*.styles.ts`, or a preset
  option), since Metro caches each file's transform on that file alone.
