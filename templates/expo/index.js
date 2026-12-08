// Must come first: React-free RN environment setup, in place of RN's InitializeCore.
import '@vipierozan99/solid-native-renderer/setup';
// Expo's runtime (its web globals: URL, TextDecoder, expo/fetch, ...) without the `expo`
// package's entry, which sets up React's AppRegistry.
import '@vipierozan99/solid-native-expo/runtime';
// Installs the UI thread before anything renders (UI values, on<Event>UI props, TextInput's
// `format`). Metro's inline requires would otherwise load it only on first use.
import '@vipierozan99/solid-native-animated';
import { registerApp } from '@vipierozan99/solid-native-renderer';
import { App } from './src/App';

// Expo's MainActivity runs the component named "main".
registerApp('main', App);
