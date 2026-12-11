/**
 * Components the tree doesn't name: Solid Native's primitives and Solid's control flow. A
 * view's children are created inside the primitive that holds them, so without this every
 * Text would read as made by `View`.
 */
export const BUILT_IN = new Set([
  "View", "Text", "ScrollView", "TextInput", "Pressable", "List",
  "For", "Index", "Repeat", "Show", "Switch", "Match", "Loading", "Errored", "Reveal", "Dynamic", "Portal",
  // Components without a name: nativeComponent's and requireNativeView's, among others.
  "Anonymous",
  // A context's provider (the gesture root's, around every surface).
  "provider",
]);
