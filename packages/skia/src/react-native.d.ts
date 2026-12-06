// The deep imports this package makes, untyped by React Native (see the renderer's react-native.d.ts).
declare module "react-native/Libraries/TurboModule/TurboModuleRegistry" {
  export function getEnforcing<T>(name: string): T;
  export function get<T>(name: string): T | null;
}
