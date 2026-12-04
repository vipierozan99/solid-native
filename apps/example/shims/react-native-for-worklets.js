// What react-native-worklets imports from 'react-native' (only TurboModuleRegistry, in
// specs/NativeWorkletsModule.ts), without the package index: Metro bundles everything the
// index can load, React's renderers included. See metro.config.js.
import * as TurboModuleRegistry from 'react-native/Libraries/TurboModule/TurboModuleRegistry';

export { TurboModuleRegistry };
