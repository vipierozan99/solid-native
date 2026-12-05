// Stands in for `react-native/Libraries/Utilities/BackHandler` under vitest (vitest.config.ts).
// `press()` plays Android's system Back: the latest listener first, until one returns true.
type Listener = () => boolean | null | undefined;
const listeners: Listener[] = [];

export default {
  addEventListener(_event: "hardwareBackPress", listener: Listener) {
    listeners.push(listener);
    return {
      remove() {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      },
    };
  },
  exitApp() {},
  /** Test only: returns whether a listener handled it. */
  press(): boolean {
    for (const listener of [...listeners].reverse()) if (listener()) return true;
    return false;
  },
};
