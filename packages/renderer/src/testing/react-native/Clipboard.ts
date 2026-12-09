// Stands in for `react-native/Libraries/Components/Clipboard/Clipboard` under vitest: an
// in-memory clipboard.
let content = "";

export function resetClipboard(): void {
  content = "";
}

export default {
  getString: (): Promise<string> => Promise.resolve(content),
  setString: (text: string): void => void (content = text),
};
