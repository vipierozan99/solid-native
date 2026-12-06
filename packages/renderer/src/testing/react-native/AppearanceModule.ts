// Stands in for `react-native/Libraries/Utilities/Appearance` under vitest (vitest.config.ts).
// `setColorScheme` sends a change at once, as native's `appearanceChanged` does.
type Scheme = "light" | "dark";
let scheme: Scheme = "light";
const listeners = new Set<(preferences: { colorScheme: Scheme }) => void>();

export function getColorScheme(): Scheme {
  return scheme;
}

export function setColorScheme(next: Scheme | "auto" | "unspecified"): void {
  scheme = next === "dark" ? "dark" : "light";
  for (const listener of listeners) listener({ colorScheme: scheme });
}

export function addChangeListener(listener: (preferences: { colorScheme: Scheme }) => void) {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
}
