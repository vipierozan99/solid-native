# Diagnostics

In dev builds, Solid 2 reports common reactivity mistakes as diagnostics: a code
(`STRICT_READ_UNTRACKED`), a message, the component path, and a link to its docs. Solid Native
adds its own, for mistakes that only show up on the native side: a color native can't read, a
list that doesn't virtualize. Both go to the same places: the Console (Metro's terminal, logcat,
RN DevTools) and the dev overlay. They also go to `OBSERVE.diagnostics` (from `solid-js`), which
tests and tools can read.

Release builds have none of this: Solid's production build reports nothing, and the renderer's
checks are behind `__DEV__`.

## Plan

Status: in progress. Each item is committed on its own.

1. **A channel for our own warnings.** `devWarn` (renderer) sends a diagnostic with an `SN_`
   code through `OBSERVE.diagnostics.emit`, so it reaches the same subscribers as Solid's. It
   prints it like Solid does (message, component path, location, a link to this page), once
   per code and key. The ad-hoc `console.warn`s in the packages move to it.
2. **Component names and source locations.** `@solidjs/babel-plugin` gives `createComponent`
   the tag and its `file:line:col` only in DOM and SSR output, not universal. A pass in the
   babel preset (and the Vitest plugin) adds them, and the renderer's `createComponent` passes
   them on. Warnings then end with `at src/App.tsx:18:3`.
3. **Named prop bindings.** The effect that writes a native view's props is named by what it
   writes (`RCTView.style, onPress`), so a warning raised inside it says which prop.
4. **Warnings in the dev overlay.** The overlay subscribes to `OBSERVE.diagnostics`. Warnings
   don't take over the screen as errors do: a small badge shows how many there are, and tapping
   it opens them in the overlay.
5. **Invalid colors** (`SN_INVALID_COLOR`): a color string native can't read becomes nothing.
6. **Event handlers that aren't functions** (`SN_HANDLER_NOT_FUNCTION`): `onPress={save()}`.
7. **Props a native view doesn't have** (`SN_UNKNOWN_NATIVE_PROP`): Fabric drops them, so a
   typo does nothing. Checked against the view's native config.
8. **A prop written from JS on every frame** (`SN_PROP_EVERY_FRAME`): an animation driven by a
   signal; `createUIMemo` runs it on the UI thread.
9. **A list that doesn't virtualize** (`SN_LIST_NOT_VIRTUALIZED`): a list that renders every
   row because it isn't height-limited, typically inside a ScrollView that scrolls the same way.
10. **Layout checks**: a pressable smaller than the platform's minimum touch target
    (`SN_SMALL_TOUCH_TARGET`, advisory), an `Image` from a URI with no size (`SN_IMAGE_NO_SIZE`).
11. **Tests**: `@solid-native/testing` collects diagnostics during a test; the repo's tests
    fail on unexpected ones.

## iOS

Nothing here depends on Android. Item 7 needs the view's config on iOS too: RN reads it from
the view manager there as well (`getNativeComponentAttributes`), but that's unchecked. Item 10's
minimum is 44 pt on iOS, 48 dp on Android.
