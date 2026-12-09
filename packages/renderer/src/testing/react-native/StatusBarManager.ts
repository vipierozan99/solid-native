// Stands in for RN's `NativeStatusBarManagerAndroid`/`IOS` under vitest (vitest.config.ts):
// records what JS set, in `calls`, and the bar as it now is, in `statusBar`.
export const calls: unknown[][] = [];
export const statusBar: { barStyle: string | null; hidden: boolean } = { barStyle: null, hidden: false };

export function resetStatusBarManager(): void {
  calls.length = 0;
  statusBar.barStyle = null;
  statusBar.hidden = false;
}

export default {
  getConstants: () => ({ HEIGHT: 24 }),
  setStyle: (...args: unknown[]) => {
    calls.push(["setStyle", ...args]);
    statusBar.barStyle = args[0] as string;
  },
  setHidden: (...args: unknown[]) => {
    calls.push(["setHidden", ...args]);
    statusBar.hidden = args[0] as boolean;
  },
};
