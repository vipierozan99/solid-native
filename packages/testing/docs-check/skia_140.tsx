// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { installFakeSkia } from "@vipierozan99/solid-native-skia/testing";
const skia = installFakeSkia(); // in a module imported before @vipierozan99/solid-native-skia

render(() => <Chart />);
expect(skia.recording().calls).toContainEqual(["drawCircle", expect.objectContaining({ r: 5 })]);
expect(skia.values()).toEqual([20]); // after UI frames

export {};
