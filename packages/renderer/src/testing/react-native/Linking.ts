// Stands in for `react-native/Libraries/Linking/Linking` under vitest. `openURL` records the URL in
// `openedURLs`; `canOpenURL` answers `canOpen` (true unless a test says otherwise); `openURLFromOutside`
// plays another app opening a link to this one (the `url` event), as native sends it.
type Listener = (event: { url: string }) => void;
const listeners = new Set<Listener>();
export const openedURLs: string[] = [];
export const linking = { initialURL: null as string | null, canOpen: (_url: string): boolean => true };

export function resetLinking(): void {
  openedURLs.length = 0;
  listeners.clear();
  linking.initialURL = null;
  linking.canOpen = () => true;
}

export function openURLFromOutside(url: string): void {
  for (const listener of [...listeners]) listener({ url });
}

export default {
  openURL: async (url: string): Promise<void> => {
    if (!linking.canOpen(url)) throw new Error(`Could not open URL '${url}': No Activity found to handle Intent`);
    openedURLs.push(url);
  },
  canOpenURL: async (url: string): Promise<boolean> => linking.canOpen(url),
  getInitialURL: async (): Promise<string | null> => linking.initialURL,
  openSettings: async (): Promise<void> => void openedURLs.push("app-settings:"),
  sendIntent: async (action: string): Promise<void> => void openedURLs.push(`intent:${action}`),
  addEventListener(_event: "url", listener: Listener) {
    listeners.add(listener);
    return { remove: () => void listeners.delete(listener) };
  },
};
