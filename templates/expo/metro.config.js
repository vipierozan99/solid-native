const { getDefaultConfig } = require('expo/metro-config');
const { withSolidNative } = require('@vipierozan99/solid-native-metro-config');

// Expo's config: `expo start` asks Metro for `.expo/.virtual-metro-entry`, which only it serves.
module.exports = withSolidNative(getDefaultConfig(__dirname));
