// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { createUIMemo, createUIValue, toUI } from "@vipierozan99/solid-native-animated";

const scroll = createUIValue(0); // set from the UI thread, e.g. a scroll or gesture worklet
const compact = toUI(() => query().length > 0); // a JS value, delivered with its commit
const height = createUIMemo(() => {
  "worklet";
  return compact() ? 56 : Math.max(56, 140 - scroll());
});

<View style={{ height, opacity: scroll, transform: [{ translateX: scroll }] }} />;

export {};
