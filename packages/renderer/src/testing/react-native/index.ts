// Bare 'react-native' in tests, for libraries' sources that import from it (react-native-svg's
// prop extraction): what the app's React-free shim (metro-config's react-native-without-react.js)
// gives them, as far as tests need it.
export { default as processColor } from "react-native/Libraries/StyleSheet/processColor";
export { default as Platform } from "./Platform";
