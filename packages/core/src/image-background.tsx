import type { JSX } from "@vipierozan99/solid-native-renderer";
import { forward } from "./forward";
import { Image, type ImageProps } from "./image";
import { View, type Style } from "./index";
import { StyleSheet, type ImageStyle, type StyleProp } from "./style";

export interface ImageBackgroundProps extends ImageProps {
  /** The image's own style, over its default (filling the view). */
  imageStyle?: StyleProp<ImageStyle>;
  /** The inner `Image`'s host node; `ref` is the outer view's. */
  imageRef?: (node: unknown) => void;
}

const OWN = new Set(["children", "style", "imageStyle", "imageRef", "ref", "importantForAccessibility"]);

/**
 * RN's `ImageBackground`: a `View` with the image filling it behind its children. `style` is the
 * view's; the image gets the rest of the props (`source`, `resizeMode`, `testID`, …) as RN's
 * does, and `imageStyle` on top. The view's `width` and `height` are given to the image too:
 * an image from a URI has no size of its own.
 */
export function ImageBackground(props: ImageBackgroundProps): JSX.Element {
  const extra = {
    get style() {
      const flat = (StyleSheet.flatten as (style: unknown) => { width?: unknown; height?: unknown } | undefined)(props.style);
      return [StyleSheet.absoluteFill, { width: flat?.width, height: flat?.height }, props.imageStyle];
    },
    get importantForAccessibility() {
      return props.importantForAccessibility;
    },
  };
  // Only when given: a `ref` that's undefined would be called.
  if ("imageRef" in props) Object.defineProperty(extra, "ref", { get: () => props.imageRef, enumerable: true });
  const imageProps = forward(props, OWN, extra) as ImageProps;
  return (
    <View style={props.style as Style} ref={props.ref as never} importantForAccessibility={props.importantForAccessibility}>
      <Image {...imageProps} />
      {props.children}
    </View>
  );
}
