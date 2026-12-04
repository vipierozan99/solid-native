// Must come first: React-free RN environment setup (see the module for why it replaces InitializeCore).
import '@solid-native/renderer/setup';
import { registerApp } from '@solid-native/renderer';
import { Root } from './src/Root';
import { name as appName } from './app.json';

registerApp(appName, Root);
