// Must come first: React-free RN environment setup, in place of RN's InitializeCore.
import '@solid-native/renderer/setup';
// Expo's runtime (its web globals: URL, TextDecoder, expo/fetch, ...) without the `expo`
// package's entry, which sets up React's AppRegistry.
import '@solid-native/expo/runtime';
// Installs the UI thread before anything renders (UI values, on<Event>UI props, TextInput's
// `format`). Metro's inline requires would otherwise load it only on first use.
import '@solid-native/animated';
import { registerApp } from '@solid-native/renderer';
import { App } from './src/App';

// Expo's MainActivity runs the component named "main".
registerApp('main', App);
