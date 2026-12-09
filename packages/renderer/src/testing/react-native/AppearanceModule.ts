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

/** Back to light, between tests: a change event if that's a change. */
export function resetColorScheme(): void {
  if (scheme !== "light") setColorScheme("light");
}

export function addChangeListener(listener: (preferences: { colorScheme: Scheme }) => void) {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
}
