# Vendored `@solidjs/universal`

`universal.js` is `@solidjs/universal@2.0.4`'s `dist/universal.dev.js` (dev and prod differ
only in debug names for renderer effects, which production ignores). `universal.d.ts` is its
`types/universal.d.ts`, unchanged.

## Local changes (search `solid-native:`)

- **Text node reuse.** Upstream `normalize` creates new text nodes for every string in a
  children array on each update, so `<Text>Count: {n()}</Text>` replaces both raw texts. Now
  strings become nodes in `insertExpression` (apply phase), reusing the previous text node at
  the same index via `replaceText`, as `@solidjs/web` does. `insertExpression` returns the
  mounted value so callers keep the reused nodes as `current`.

## Upgrading

Diff the new `dist/universal.dev.js` against the upstream version above, apply it here, and
keep the marked changes. Drop this vendor copy once text reuse lands upstream.
