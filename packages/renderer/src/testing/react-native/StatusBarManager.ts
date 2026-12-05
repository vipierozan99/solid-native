// Stands in for RN's `NativeStatusBarManagerAndroid`/`IOS` under vitest (vitest.config.ts):
// records what JS set, in `calls`.
export const calls: unknown[][] = [];

export default {
  getConstants: () => ({ HEIGHT: 24 }),
  setStyle: (...args: unknown[]) => void calls.push(["setStyle", ...args]),
  setHidden: (...args: unknown[]) => void calls.push(["setHidden", ...args]),
};
