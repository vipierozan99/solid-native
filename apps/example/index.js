// Must come first: React-free RN environment setup (see the module for why it replaces InitializeCore).
import '@vipierozan99/solid-native-renderer/setup';
// Installs UI values and the `layout`, `entering`, `exiting` and `sharedTransitionTag` props
// before anything renders: a screen that only sets those props imports nothing from it, and
// Metro's inline requires would otherwise load it only when one of its functions is first called.
import '@vipierozan99/solid-native-animated';
import { registerApp } from '@vipierozan99/solid-native-renderer';
import { Root } from './src/Root';
import { name as appName } from './app.json';

registerApp(appName, Root);
