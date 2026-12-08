# HelloSolid

A Solid Native app on Expo's tooling (docs/dx.md, "Expo"). `android/` isn't checked in:
`expo prebuild` makes it from `app.json` and the config plugins (`@vipierozan99/solid-native-expo` adds what
Solid Native needs), so it can be deleted and made again.

```bash
pnpm install
pnpm prebuild     # expo prebuild -p android: makes android/
pnpm android      # expo run:android: builds, installs and starts Metro
pnpm test         # unit tests (Vitest)
```

Expo's modules with an imperative API work as they are (`expo-constants`, `expo-file-system`);
their native views through `requireNativeView` from `@vipierozan99/solid-native-expo/views`. Modules whose
API is React components or hooks need a Solid wrapper.
