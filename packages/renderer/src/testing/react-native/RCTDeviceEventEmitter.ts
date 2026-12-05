// Stands in for `react-native/Libraries/EventEmitter/RCTDeviceEventEmitter` under vitest
// (vitest.config.ts): what native emits to JS (`emit` plays native).
type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Set<Listener>>();

export default {
  addListener(event: string, listener: Listener) {
    let set = listeners.get(event);
    if (!set) listeners.set(event, (set = new Set()));
    set.add(listener);
    return { remove: () => set!.delete(listener) };
  },
  emit(event: string, ...args: unknown[]): void {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(...args);
  },
};
