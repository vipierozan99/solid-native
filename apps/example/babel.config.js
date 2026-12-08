// The React bench bundle (metro.react.config.js sets this) is ordinary React Native code and
// needs the preset's React JSX transform; the Solid app must not get it.
const reactBench = process.env.SOLID_NATIVE_REACT_BENCH === '1';

module.exports = reactBench
  ? { presets: ['module:@react-native/babel-preset'], plugins: ['react-native-worklets/plugin'] }
  : { presets: ['@vipierozan99/solid-native-babel-preset'] };
