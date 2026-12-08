// Installed before @vipierozan99/solid-native-skia loads: the package reads Skia's API when it loads, as an
// app does after Skia's native setup.
import { installFakeSkia } from "../src/testing";

export const skia = installFakeSkia();
