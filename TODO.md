# TODO

From dogfooding 0.0.1: a todo app made with `pnpm create @vipierozan99/solid-native --expo`
on the Android emulator (full log: the app's FRICTION.md).

## Release

- [x] **Placeholders on `latest`.** The staged publish put `0.0.0-stage` "Temporary package
      placeholder" versions on `latest`, and some names returned 404. While it ran,
      `pnpm create @vipierozan99/solid-native` failed with `ERR_PNPM_FETCH_404`. Publish
      placeholders under another dist-tag (`stage`), and publish `create-solid-native` last.
      Done: `pnpm release` publishes the scaffolder last (scripts/release.mjs).
- [x] **Tarballs 404 after the metadata says 0.0.1.** `pnpm install` failed on
      `solid-native-babel-preset-0.0.1.tgz` for minutes after `npm view` already reported
      0.0.1 (CDN lag). End the release with a smoke job that checks every tarball returns 200,
      then runs `pnpm create … --expo && pnpm install && pnpm test`.
      Done: `pnpm release` waits for every tarball, then smoke-tests an app from npm; `--check 0.0.1` passes.
- [x] **pnpm 11's `minimumReleaseAge`.** `pnpm create` excluded the scaffolder by itself,
      but the app pulls ten packages that are just as new. Have the scaffolder write
      `minimumReleaseAgeExclude: ["@vipierozan99/*"]` into the app's `pnpm-workspace.yaml`,
      or say so in the README.
      Done: the scaffolder writes the exclude, from npm.
- [x] **`expo install` hangs without a TTY.** Under pnpm 11 it runs `pnpm add`, which waits
      on a prompt forever (agents, CI). `pnpm add … </dev/null` works. Add a README note.
      Done: in the Expo template's README.

## Testing (`packages/testing`)

- [x] **`fireEvent.press` throws when `onPress` unmounts the Pressable** (Dismiss, Clear,
      Close). `packages/testing/src/index.ts` `press()` sends BEGAN/ACTIVE/END itself, with no
      liveness check: `Error: No live gesture handler N`. The throw also skips `flush()`, so
      `onPress`'s writes aren't on screen, which looks like a second bug.
      `FakeGestureHandler.release` in `packages/gestures/src/testing.ts` already guards this
      with `live(tag)`: use it (or the same check) and flush in a `finally`. Repro:
      ```tsx
      const [on, setOn] = createSignal(true);
      render(() => <Show when={on()}><Pressable testID="x" onPress={() => setOn(false)}><Text>x</Text></Pressable></Show>);
      fireEvent.press(screen.getByTestId("x")); // throws after onPress ran
      ```
      Done: presses skip a handler whose view went, and always flush.
- [x] **Queries return List's hidden recycled rows.** `List` keeps recycled slots under
      `display: "none"` (`packages/core/src/list.tsx`, the slot's `View`), still bound to an
      item, with the same testIDs. After deleting A from [A, B], `queryAllByTestId` gave B
      twice, and `getByTestId` throws "multiple". Skip `display: none` subtrees by default
      (like RNTL's `includeHiddenElements: false`), with an option to include them.
      Done: every query leaves out hidden views; `includeHiddenElements` includes them.
- [x] **`SN_SMALL_TOUCH_TARGET` fires in every test.** The fake gives every view
      `RenderOptions.layout` (100×40 by default, `index.ts` `render`) and ignores styles, so a
      Pressable with `minHeight: 56` warns on each run. Turn the check off under the fake, or
      default to ≥ 48×48, or use explicit size styles when present.
      Done: off until the test gives sizes (`layout`, `fireEvent.layout`).

## Core / runtime

- [ ] **RN 0.89 on the emulator.** The example and the bare template are on 0.89 (Expo apps stay
      on 0.88.1 until Expo SDK 59), but haven't run on a device yet. Run the device checks and
      benchmarks, and the transitions demo: RN 0.89's AnimationBackend registry keeps a null as a
      reset that every later JS commit re-applies, where 0.88 dropped it, so a style key a binding
      releases with null (no `RESET_VALUES` entry, `packages/animated/src/graph.ts`) may stay at
      its default instead of returning to the view's own style.
- [ ] **(flaky) A tap right after List re-binds rows is sometimes dropped.** With `adb shell
      input tap`: change filter (the List's `each` changes, slots re-bound or re-shown), then
      within ~100–200 ms tap a row's Pressable. `onPress` sometimes doesn't fire (4/4 in one
      run, not reliable in others). ≥ 0.5 s later it always works, and rows whose slot stayed
      visible take the fast tap. Not a stale press-rect size (`press.ts` measures at press
      start). Suspect a race between the slot's display/position commit and RNGH
      attaching/hit-testing.
      Not reproduced: about 30 fast rounds on the emulator, with the todo app's own code (the example's `todo` screen), the keyboard up, and 0.0.1's tap config. e2e/todo.e2e.ts keeps checking it. Reopen with a device log if it shows up again.
- [x] **`Can't cancel already finished gesture` on every tap.** logcat shows
      `W ReactNative: Can't cancel already finished gesture. Is a child View trying to start a
      gesture from an UP/CANCEL event?` for each tap, working ones included. Find what sends
      the cancel after UP, or explain it in docs/diagnostics.md.
      Done: taps don't ask RN to cancel a JS touch that already ended (`cancelsJSResponder: false`).

- [x] **`autoFocus` doesn't raise the keyboard.** `TextInput` passes `autoFocus` as a native
      prop only (`packages/core/src/text-input.tsx`). RN's JS TextInput also calls `focus()` after
      mount, which is what shows the soft keyboard. Seen: cursor in the input,
      `dumpsys input_method` → `mInputShown=false`. Dispatch `focus` after the first commit when
      `autoFocus` is set.
      Done: a focus retries until the keyboard is up. On a plain screen it already worked; in a Modal it didn't (e2e/focus.e2e.ts).
- [x] **`focus()` in `Modal`'s `onShow` doesn't raise the keyboard either.** `onShow` fires with
      the handle set, but the keyboard stays hidden; `setTimeout(() => input.focus(), 300)` works.
      The dialog window doesn't have focus yet when `onShow` fires. Fire `onShow` after the
      window gains focus, or have TextInput retry focus then.
      Done: the same retries.
- [x] **`pointerEvents` missing from `ViewProps`.** It works (List uses it) only through
      `[prop: string]: unknown`, which also lets typos like `testId=` typecheck. Declare the
      common RN View props and narrow or drop the index signature.
      Done: ViewProps declares RN's View props and rejects unknown ones (any `on…` stays open). It caught two demos passing `value` to TextInput.

## Template / scaffolder

- [x] **README points at `docs/dx.md`**, a repo path the app doesn't have, and doesn't link the
      docs site. Rewrite repo-relative references to https://vipierozan99.github.io/solid-native/.
      Done: both templates' READMEs link the docs site.
- [x] **Status bar icons are white on the template's light background.** Nothing renders a
      `StatusBar`. Add `<StatusBar barStyle="auto" />` (or `dark-content`) to the template.
      Done: the template sets `dark-content`.

## Docs

- [x] **Forms in a Modal.** On Android the keyboard covers a `Modal` sheet's input (as in RN with
      `statusBarTranslucent`). Core's `KeyboardAvoidingView behavior="padding"` as the Modal's
      root fixes it. Say so in docs/components.md (Modal).
      Done: docs/components.md.
- [x] **Unit-testing state outside `render`.** Solid 2 throws `REACTIVE_WRITE_IN_OWNED_SCOPE` for
      writes inside `createRoot`'s body. Show "create in the root, call outside" in the testing docs.
      Done: docs/testing.md, "State without a screen".

- [x] **`For` vs `List` callback shapes.** Solid 2's default `For` passes the item as a value;
      `List` passes `item` as an accessor (rows are recycled). Say so side by side in docs/list.md.
      Done: docs/list.md, and docs/dx.md "Coming from React or Solid 1".
- [x] **Solid 2 batched writes.** `setA(2); a()` returns 1 until `flush()`. Flag it for people
      from Solid 1/React; recommend updater functions when a handler reads what it just wrote.
      Done: docs/dx.md, "Coming from React or Solid 1".