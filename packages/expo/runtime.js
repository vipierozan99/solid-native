// Expo's runtime for a Solid Native app: the web globals Expo's modules expect (URL,
// URLSearchParams, TextDecoderStream, DOMException, structuredClone, FormData's patch, and
// expo/fetch as fetch). Import it at the top of the app's entry (index.js), in place of the
// `expo` package's entry, which also sets up React's AppRegistry.
//
// It begins by loading RN's environment setup; @vipierozan99/solid-native-metro-config resolves that to the
// renderer's, which has already run.
require('expo/build/winter');
