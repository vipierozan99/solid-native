// Must come first: React-free RN environment setup (see the module for why it replaces InitializeCore).
import '@vipierozan99/solid-native-renderer/setup';
// Installs the UI thread before anything renders: `on<Event>UI` props and TextInput's `format`
// need it even on screens that import nothing else from it (Metro's inline requires would
// otherwise load it only when one of its functions is first called).
import '@vipierozan99/solid-native-animated';
import { registerApp } from '@vipierozan99/solid-native-renderer';
import { Root } from './src/Root';
import { name as appName } from './app.json';

registerApp(appName, Root);
