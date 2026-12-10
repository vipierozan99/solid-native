# SVG

`@vipierozan99/solid-native-svg` draws vector graphics with react-native-svg's native views, with
Solid components in place of react-native-svg's React ones. This page covers setup, the elements,
touch, markup, animating, and how it compares with react-native-svg on React. The app installs
react-native-svg 15.16 for its native code; this package doesn't load its React code. The demo is
the example's "SVG" screen (`--es screen svg`).

```tsx
import { Circle, Defs, LinearGradient, Path, Rect, Stop, Svg, Text } from "@vipierozan99/solid-native-svg";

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

Setup: add `react-native-svg` (15.16) and `@vipierozan99/solid-native-svg` to the app, then rebuild the native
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
| `Symbol` | `RNSVGSymbol` | Drawn only where a `Use` refers to it, scaled from its `viewBox`. |
| `Pattern` | `RNSVGPattern` | A tile for `fill="url(#id)"` or `stroke`. |
| `Marker` | `RNSVGMarker` | Drawn at a path's vertices: `markerStart`, `markerMid`, `markerEnd`, `marker`. |
| `Image` | `RNSVGImage` | `href`: `require("./a.png")`, `{ uri }` or a URL. `onLoad`. |
| `TextPath` | `RNSVGTextPath` | Text along `href="#path"`, inside a `Text`. |
| `ForeignObject` | `RNSVGForeignObject` | Solid Native views inside the drawing. |
| `Filter` and `FeBlend`, `FeColorMatrix`, `FeComposite`, `FeDropShadow`, `FeFlood`, `FeGaussianBlur`, `FeMerge` (`FeMergeNode`), `FeOffset` | `RNSVGFilter`, `RNSVGFe…` | Used by `filter="url(#id)"`. The primitives react-native-svg draws natively; `FeDropShadow` is made of the others, as in react-native-svg. |
| `SvgXml`, `SvgUri` | | SVG markup, from a string or a URL ("Markup"). |

Every shape also takes `onPress`, `onPressIn`, `onPressOut`, `onLongPress` ("Touch"), `fill`, `fillOpacity`, `fillRule`, `stroke` and the other stroke props,
`opacity`, `transform` (an SVG transform string, an RN-style list or a matrix), `translate`,
`scale`, `rotation`, `origin`, `id`, `clipPath`, `mask`, `marker*`, `display`, `style` (merged
under the props, as in react-native-svg) and `testID`. Prop names and values are
react-native-svg's, so its docs and examples apply.

## How it works

Each component ports its element's `render()` from react-native-svg 15.16: the same native
component and the same native props. The prop conversion is react-native-svg's own code, imported
compiled (`react-native-svg/lib/module/lib/extract/*`, typed by our own declarations, as the
package's TypeScript sources don't pass strict settings): fill and stroke become brushes, transform
props become a matrix, a viewBox becomes its parts. Those modules only
need `processColor` from `react-native`, which the app's React-free `react-native` provides
(docs/dx.md, "Libraries"). The responder code (touch handling), the gradient and filter code and the
markup parser use React, so the package has its own versions of them.

A component reruns its conversion when a prop it reads changes. It sends native only the props
whose values changed: a rebuilt brush or matrix that equals the last one isn't sent again.

The components also apply react-native-svg's `defaultProps`. Without them native crashes: it reads
a missing length (a `Rect` with no `x`) as null.

## Touch

A shape with a press handler (`onPress`, `onPressIn`, `onPressOut`, `onLongPress`) takes taps on
the shape itself, not on its bounding box: tapping the corner of a square around a circle doesn't
press the circle.

```tsx
<Circle cx={50} cy={50} r={30} fill="#2b6cb0" onPress={() => setCount(count() + 1)} />
```

SVG elements are drawn inside the `Svg`'s single native view, so a gesture can't be attached to
one. Native finds the shape under a finger instead, for shapes marked `responsible`, and React
Native sends that shape the touch events (`topTouchStart`, …). The package sets `responsible`
while a shape has a press handler, and makes presses from the touch events, as react-native-svg's
responder code does: press in, then press (or long press after `delayLongPress`, 500 ms) and press
out; a move of more than 10 dp cancels. `disabled` turns it off.

These are touch events, not a gesture: a ScrollView around the drawing doesn't wait for them. A
drag that starts on a shape scrolls the ScrollView and doesn't press the shape (checked on the
emulator: the finger moves past the slop, or the touch is cancelled). For a press with
Pressable's feedback, wrap the `Svg` in a `Pressable`.

## Markup

`SvgXml` draws a string of SVG; `SvgUri` fetches one (an `http(s)` or `file` URL, or a
`data:image/svg+xml` URI). Props given to them override the root `<svg>`'s:

```tsx
<SvgXml xml={`<svg viewBox="0 0 24 24"><path d="M12 2l3 7h7…"/></svg>`} width={48} height={48} fill="#805ad5" />
<SvgUri uri="https://example.com/logo.svg" width={120} height={40} onError={console.warn} fallback={<Text>…</Text>} />
```

The parser is react-native-svg's, ported: attributes become props (camelCased, `stroke-width`
→ `strokeWidth`, numbers as numbers), `style="…"` becomes a style object, and each tag becomes
the component of the same name. Tags with no component (`<title>`, `<desc>`, `<metadata>`) draw
nothing. `parse(xml)` and `SvgAst` are exported for markup you want to change before drawing.

Not supported: `<style>` elements and `class` selectors (react-native-svg's `SvgCss` needs a CSS
engine, `css-select` and `css-tree`), and the filters react-native-svg doesn't draw natively
(`feTurbulence`, `feMorphology`, lighting, …), which it skips with a warning.

## Animating

A UI value from `@vipierozan99/solid-native-animated` can go in a number prop, in `fill` and `stroke`, and in
the transform props. It is then updated on the UI thread, frame by frame, with no JS involved.
Example: a progress ring whose `strokeDashoffset` follows a timing, and a dot that moves and
changes color with it:

```tsx
const progress = createUIValue(0);
const RING = 2 * Math.PI * 40;

<Circle
  cx={50} cy={50} r={40} stroke="#2b6cb0" strokeWidth={12} fill="none"
  strokeDasharray={[RING, RING]}
  strokeDashoffset={createUIMemo(() => RING * (1 - progress()))}
/>;
<Circle
  cx={createUIMemo(() => 30 + 140 * progress())} cy={30} r={20}
  fill={createUIMemo(() => interpolateColor(progress(), [0, 1], ["#38a169", "#805ad5"]))}
/>;
<G rotation={createUIMemo(() => 45 * progress())} origin="30, 30">…</G>;

progress.set(withTiming(1));
```

This works because the renderer sends a non-style prop that holds a UI value to the UI thread
(docs/animated.md, "API", the Props item). What native gets depends on the prop:

- Geometry (`cx`, `r`, `x`, `width`, `x1`, `d`, …) needs no conversion and goes through as given.
  A UI memo returning a path string animates `d`.
- The props extraction converts (`opacity`, `strokeWidth`, `strokeOpacity`, `fillOpacity`,
  `strokeDashoffset`, `strokeMiterlimit`) skip it when they hold one: extraction would read a UI
  value as a number.
- `fill` and `stroke` holding a color: native takes a brush, so a UI memo the package makes
  converts the color into one on the UI thread (`processColorUI` from `@vipierozan99/solid-native-animated`).
- The transform props (`translateX`, `rotation`, `scale`, `origin`, …, `x`/`y` on a group, and a
  `transform` list or matrix) holding UI values anywhere: a UI memo computes the `matrix` on the
  UI thread, with react-native-svg's transform math ported to a worklet (src/ui.ts).

These memos are made once per element and kept while the UI values they read stay the same.
The package needs `@vipierozan99/solid-native-animated` for them, a peer dependency.

Things that can't be UI values: a paint server in `fill` (`url(#id)`), an SVG transform string
(`"rotate(45)"`), `points`, and gradient stops.

Each UI-thread change still redraws the whole `<Svg>`: on Android, react-native-svg draws it into
a bitmap on the CPU whenever any element changes. That's fine for icons, rings and small charts;
for large canvases or many moving elements, `@vipierozan99/solid-native-skia` draws on the GPU (docs/skia.md).

## Compared with react-native-svg on React

| | react-native-svg (React) | @vipierozan99/solid-native-svg |
| --- | --- | --- |
| Elements | All of the above | The same |
| Filters | Those it draws natively; others warn | The same |
| `SvgXml`, `SvgUri` | Yes | Yes |
| `SvgCss`, `SvgCssUri` (`<style>` and classes) | Yes | No |
| `LocalSvg` (an `.svg` asset by `require`) | Yes | No |
| Touch on shapes (`onPress` on a `Path`) | Yes, through its responder code | Yes ("Touch") |
| Animated props | Reanimated's `useAnimatedProps` | A UI value in the prop (numbers, fill, stroke, transforms) |
| `.svg` files as components | react-native-svg-transformer | No |
| Refs' methods (`getBBox`, `isPointInFill`, `toDataURL`, …) | Yes | No |

## iOS

Not built yet, like the rest of iOS. Nothing here is Android-only by design: the elements other
than `Svg` have the same native names on iOS, and the UI-value path is the shared C++ one. `Svg`
needs a platform switch: on iOS its native view is `RNSVGSvgView`, not `RNSVGSvgViewAndroid`. Touch on shapes uses the same `responsible` flag and native
hit-testing there (`RNSVGSvgView`'s `hitTest`), with UIKit's touches reaching React Native's
touch events as on Android; unchecked.
