# SVG

`@solid-native/svg` draws vector graphics with react-native-svg's native views. Its components are
Solid components in place of react-native-svg's React ones. The app installs react-native-svg
15.16 for its native code; this package doesn't load its React code. The demo is the example's
"SVG" screen (`--es screen svg`).

```tsx
import { Circle, Defs, LinearGradient, Path, Rect, Stop, Svg, Text } from "@solid-native/svg";

<Svg width={200} height={100} viewBox="0 0 200 100">
  <Defs>
    <LinearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
      <Stop offset={0} stopColor="#38a169" />
      <Stop offset={1} stopColor="#805ad5" />
    </LinearGradient>
  </Defs>
  <Rect width={100} height={100} fill="url(#fade)" />
  <Circle cx={150} cy={50} r={40} stroke="black" strokeWidth={4} fill="none" />
  <Path d="M10 90 L50 10 L90 90" stroke="white" strokeWidth={6} fill="none" />
  <Text x={110} y={95} fontSize={12}>Hello</Text>
</Svg>;
```

Setup: add `react-native-svg` (15.16) and `@solid-native/svg` to the app, then rebuild the native
app so react-native-svg's native code is linked.

## What's there

| Component | Native view | Notes |
| --- | --- | --- |
| `Svg` | `RNSVGSvgViewAndroid` | `width`, `height` (both `"100%"` when neither is given), `viewBox`, `preserveAspectRatio`, `color` (for `currentColor`). Fill, stroke and font props given here are inherited by the whole drawing. |
| `G` | `RNSVGGroup` | Fill, stroke, font and transform for everything in it. |
| `Path` | `RNSVGPath` | `d`. |
| `Rect`, `Circle`, `Ellipse`, `Line` | `RNSVGRect`, … | Their geometry props. |
| `Polygon`, `Polyline` | `RNSVGPath` | `points` (a string or a list of numbers). |
| `Text`, `TSpan` | `RNSVGText`, `RNSVGTSpan` | Strings in them become spans. Font props, `x`, `y`, `dx`, `dy`, `rotate`. |
| `Defs` | `RNSVGDefs` | Holds what other elements refer to by id. |
| `LinearGradient`, `RadialGradient`, `Stop` | `RNSVGLinearGradient`, … | Used by `fill="url(#id)"` or `stroke`. A `Stop` draws nothing: its gradient reads it, and follows changes to it. |
| `ClipPath`, `Mask` | `RNSVGClipPath`, `RNSVGMask` | Used by `clipPath="url(#id)"`, `mask="url(#id)"`. |
| `Use` | `RNSVGUse` | Draws `href="#id"` again. |

Every element also takes `fill`, `fillOpacity`, `fillRule`, `stroke` and the other stroke props,
`opacity`, `transform` (an SVG transform string, an RN-style list or a matrix), `translate`,
`scale`, `rotation`, `origin`, `id`, `clipPath`, `mask`, `marker*`, `display`, `style` (merged
under the props, as in react-native-svg) and `testID`. Prop names and values are
react-native-svg's, so its docs and examples apply.

## How it works

Each component ports its element's `render()` from react-native-svg 15.16: the same native
component and the same native props. The prop conversion is react-native-svg's own code, imported
from its sources (`react-native-svg/src/lib/extract/*`): fill and stroke become brushes, transform
props become a matrix, a viewBox becomes its parts. Those files are plain TypeScript that only
needs `processColor` from `react-native`, which the app's React-free `react-native` provides
(docs/dx.md, "Libraries"). The responder code (touch handling) and the gradient code use React,
so the package has its own versions: no touch handling, and gradients read their stops as
described above.

A component reruns its conversion when a prop it reads changes. It sends native only the props
whose values changed: a rebuilt brush or matrix that equals the last one isn't sent again.

The components also apply react-native-svg's `defaultProps`. Without them native crashes: it reads
a missing length (a `Rect` with no `x`) as null.

## Animating

A UI value from `@solid-native/animated` can go in any number prop. It is then updated on the UI
thread, frame by frame, with no JS involved. Example: a progress ring whose `strokeDashoffset`
follows a timing:

```tsx
const progress = createUIValue(0);
const RING = 2 * Math.PI * 40;

<Circle
  cx={50} cy={50} r={40} stroke="#2b6cb0" strokeWidth={12} fill="none"
  strokeDasharray={[RING, RING]}
  strokeDashoffset={createUIMemo(() => RING * (1 - progress()))}
/>;

progress.set(withTiming(1));
```

This works because the renderer sends a non-style prop that holds a UI value to the UI thread
(docs/animated.md, "API", the Props item). Conversion would read a UI value as a number, so the converted props
(`opacity`, `strokeWidth`, `strokeOpacity`, `fillOpacity`, `strokeDashoffset`,
`strokeMiterlimit`) skip it when they hold one. Geometry props (`cx`, `r`, `x`, `width`, `d`, …)
need no conversion and go through as given.

Things that can't be UI values: colors (`fill`, `stroke`, which are converted into brushes),
`transform` and the other props that are converted into the matrix, and gradient stops. To move a
shape on the UI thread, animate its geometry props (`cx`, `x`), or put it in a `View` and animate
the view's `transform` style.

## Compared with react-native-svg on React

| | react-native-svg (React) | @solid-native/svg |
| --- | --- | --- |
| Elements | All of SVG 1.1's common ones, plus `Image`, `Pattern`, `Marker`, `Symbol`, `ForeignObject`, `TextPath`, filters | Those in the table above |
| `SvgXml`, `SvgUri`, `SvgCss` (draw an SVG file's markup) | Yes | Not yet |
| Touch on shapes (`onPress` on a `Path`) | Yes, through its responder code | No: wrap the `Svg` in a `Pressable` |
| Animated props | Reanimated's `useAnimatedProps` | A UI value in the prop |
| `.svg` files as components | react-native-svg-transformer | Not yet |

## iOS

Unbuilt, as the rest of iOS (CLAUDE.md). Nothing here is Android-only by design: the other
elements have the same native names on iOS, and the UI-value path is the shared C++ one. One thing
changes: on iOS, the root view is `RNSVGSvgView`, not `RNSVGSvgViewAndroid`, so `Svg` needs a
platform switch when iOS is built.
