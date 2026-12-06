import RNClipboard from "react-native/Libraries/Components/Clipboard/Clipboard";

/**
 * The system clipboard, text only: RN's `Clipboard`, which RN deprecates for
 * @react-native-clipboard/clipboard (its native module is still in RN). Loaded at first use
 * (Metro's inline requires): its native module is required when it loads.
 */
export const Clipboard: {
  getString(): Promise<string>;
  setString(content: string): void;
} = {
  getString: () => RNClipboard.getString(),
  setString: (content) => RNClipboard.setString(content),
};
