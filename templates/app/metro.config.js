const path = require('path');
const { getDefaultConfig } = require('@react-native/metro-config');
const { withSolidNative } = require('@vipierozan99/solid-native-metro-config');

// root: the solid-native repo, whose node_modules hold the packages. create-solid-native drops
// it for an app outside the repo.
module.exports = withSolidNative(getDefaultConfig(__dirname), { root: path.resolve(__dirname, '../..') });
