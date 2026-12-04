/**
 * Stands in for react-native/Libraries/LogBox/LogBox.js (Metro redirect in the app's
 * metro.config.js). The real module imports React at load time, and RN's ExceptionsManager
 * requires it in dev. LogBox is never installed here (see ./setup.ts), and uninstalled it
 * ignores every call, so these no-ops behave the same, as RN's own release-mode LogBox does.
 */
const noop = () => {};

export default {
  install: noop,
  uninstall: noop,
  isInstalled: () => false,
  ignoreLogs: noop,
  ignoreAllLogs: noop,
  clearAllLogs: noop,
  addLog: noop,
  addConsoleLog: noop,
  addException: noop,
};
