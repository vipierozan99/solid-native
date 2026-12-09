# HelloSolid

A Solid Native app on Expo's tooling. `android/` isn't checked in: `expo prebuild` makes it from
`app.json` and the config plugins (`@vipierozan99/solid-native-expo` adds what Solid Native
needs), so it can be deleted and made again.

```bash
pnpm install
pnpm prebuild     # expo prebuild -p android: makes android/
pnpm android      # expo run:android: builds, installs and starts Metro
pnpm test         # unit tests (Vitest)
pnpm lint         # ESLint, with eslint-plugin-solid's rules for what fails silently in Solid
```

Expo's modules with an imperative API work as they are (`expo-constants`, `expo-file-system`);
their native views through `requireNativeView` from `@vipierozan99/solid-native-expo/views`.
Modules whose API is React components or hooks need a Solid wrapper.

`expo install <module>` runs `pnpm add`, which under pnpm 11 can wait forever on a prompt when
there's no terminal (CI, an agent's shell). There, add the version `expo install` would pick
yourself: `pnpm add expo-file-system@~58.0.16 </dev/null`.

Docs: https://vipierozan99.github.io/solid-native/ ([Expo](https://vipierozan99.github.io/solid-native/guide/dx/#expo),
[components](https://vipierozan99.github.io/solid-native/guide/components/),
[testing](https://vipierozan99.github.io/solid-native/guide/testing/)).
