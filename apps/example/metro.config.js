const path = require('path');
const { getDefaultConfig } = require('@react-native/metro-config');
const { withSolidNative } = require('@vipierozan99/solid-native-metro-config');

// root: the pnpm workspace, whose node_modules hold the packages (node-linker=hoisted).
module.exports = withSolidNative(getDefaultConfig(__dirname), { root: path.resolve(__dirname, '../..') });
