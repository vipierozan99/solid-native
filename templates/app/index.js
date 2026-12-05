// Must come first: React-free RN environment setup, in place of RN's InitializeCore.
import '@solid-native/renderer/setup';
// Installs the UI thread before anything renders (UI values, on<Event>UI props, TextInput's
// `format`). Metro's inline requires would otherwise load it only on first use.
import '@solid-native/animated';
import { registerApp } from '@solid-native/renderer';
import { App } from './src/App';
import { name as appName } from './app.json';

registerApp(appName, App);
