# SVG

`@vipierozan99/solid-native-svg` draws vector graphics with react-native-svg's native views, with
Solid components in place of react-native-svg's React ones. This page covers setup, the elements,
touch, markup, animating, and how it compares with react-native-svg on React. The demo is the
example's "SVG" screen (`--es screen svg`).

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

Setup: add `react-native-svg` 15.16 (for its native code; its React code isn't loaded) and
`@vipierozan99/solid-native-svg`, then rebuild the native app.

## What's there

| Component | Notes |
| --- | --- |
| `Svg` | `width`, `height` (both `"100%"` when neither is given), `viewBox`, `preserveAspectRatio`, `color` (for `currentColor`). Fill, stroke and font props given here are inherited by the whole drawing. |
| `G` | Fill, stroke, font and transform for everything in it. |
| `Path` | `d`. |
| `Rect`, `Circle`, `Ellipse`, `Line` | Their geometry props. |
| `Polygon`, `Polyline` | `points` (a string or a list of numbers). |
| `Text`, `TSpan` | Strings in them become spans. Font props, `x`, `y`, `dx`, `dy`, `rotate`. |
| `Defs` | Holds what other elements refer to by id. |
| `LinearGradient`, `RadialGradient`, `Stop` | Used by `fill="url(#id)"` or `stroke`. A `Stop` draws nothing: its gradient reads it, and follows changes to it. |
| `ClipPath`, `Mask` | Used by `clipPath="url(#id)"`, `mask="url(#id)"`. |
| `Use` | Draws `href="#id"` again. |
| `Symbol` | Drawn only where a `Use` refers to it, scaled from its `viewBox`. |
| `Pattern` | A tile for `fill="url(#id)"` or `stroke`. |
| `Marker` | Drawn at a path's vertices: `markerStart`, `markerMid`, `markerEnd`, `marker`. |
| `Image` | `href`: `require("./a.png")`, `{ uri }` or a URL. `onLoad`. |
| `TextPath` | Text along `href="#path"`, inside a `Text`. |
| `ForeignObject` | Solid Native views inside the drawing. |
| `Filter` and `FeBlend`, `FeColorMatrix`, `FeComposite`, `FeDropShadow`, `FeFlood`, `FeGaussianBlur`, `FeMerge` (`FeMergeNode`), `FeOffset` | Used by `filter="url(#id)"`. The primitives react-native-svg draws natively; `FeDropShadow` is made of the others, as in react-native-svg. |
| `SvgXml`, `SvgUri` | SVG markup, from a string or a URL ("Markup"). |

Each element is react-native-svg's native view (`RNSVGPath`, `RNSVGGroup`, …; `Polygon` and
`Polyline` are `RNSVGPath`). Every shape also takes `onPress`, `onPressIn`, `onPressOut`, `onLongPress` ("Touch"), `fill`, `fillOpacity`, `fillRule`, `stroke` and the other stroke props,
`opacity`, `transform` (an SVG transform string, an RN-style list or a matrix), `translate`,
`scale`, `rotation`, `origin`, `id`, `clipPath`, `mask`, `marker*`, `display`, `style` (merged
under the props, as in react-native-svg) and `testID`. Prop names and values are
react-native-svg's, so its docs and examples apply.

## How it works

Each component ports its element's `render()` from react-native-svg 15.16: the same native view
and native props. The prop conversion (fill and stroke into brushes, transform props into a
matrix, a viewBox into its parts) is react-native-svg's own compiled code
(`react-native-svg/lib/module/lib/extract/*`, with our own type declarations); it needs only
`processColor`, which the app's React-free `react-native` provides (docs/dx.md, "Libraries").
The touch handling, gradients, filters and markup parser use React upstream, so the package has
its own versions.

A component reruns its conversion when a prop it reads changes, and sends native only the
values that changed. It applies react-native-svg's `defaultProps` too: native reads a missing
length (a `Rect` with no `x`) as null and crashes.

## Touch

A shape with a press handler (`onPress`, `onPressIn`, `onPressOut`, `onLongPress`) takes taps on
the shape itself, not on its bounding box: tapping the corner of a square around a circle doesn't
press the circle.

```tsx
<Circle cx={50} cy={50} r={30} fill="#2b6cb0" onPress={() => setCount(count() + 1)} />
```

The whole drawing is one native view, so a gesture can't be attached to a shape. Instead the
package marks a shape with a press handler `responsible`, native hit-tests the shape under the
finger, and the package turns its touch events into presses, as react-native-svg does: press in,
then press (or long press after `delayLongPress`, 500 ms) and press out; a move over 10 dp
cancels. `disabled` turns it off.

Gotcha: these are touch events, not a gesture, so a ScrollView around the drawing doesn't wait
for them. A drag that starts on a shape scrolls and doesn't press. For Pressable's feedback, wrap
the `Svg` in a `Pressable`.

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

A UI value from `@vipierozan99/solid-native-animated` can go in a number prop, `fill`, `stroke`
and the transform props, and then updates on the UI thread with no JS. A progress ring, and a dot
that moves and changes color with it:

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

The renderer sends a non-style prop holding a UI value to the UI thread (docs/animated.md,
"The model"). Geometry (`cx`, `r`, `d`, …) goes through as given; a UI memo returning a path string
animates `d`. Where native wants something converted, the package makes a UI memo per element:
`fill` and `stroke` colors become brushes (`processColorUI`), and transform props (`rotation`,
`scale`, `origin`, a `transform` list or matrix, …) become a `matrix`, with react-native-svg's
transform math ported to a worklet (src/ui.ts). `@vipierozan99/solid-native-animated` is a peer
dependency for this.

Gotchas:
- Can't be UI values: a paint server in `fill` (`url(#id)`), an SVG transform string
  (`"rotate(45)"`), `points`, and gradient stops.
- Each UI-thread change still redraws the whole `<Svg>`: on Android, react-native-svg draws it
  into a bitmap on the CPU. Fine for icons, rings and small charts; for large canvases or many
  moving elements, use `@vipierozan99/solid-native-skia` (docs/skia.md).

## Compared with react-native-svg on React

| | react-native-svg (React) | @vipierozan99/solid-native-svg |
| --- | --- | --- |
| `SvgCss`, `SvgCssUri` (`<style>` and classes) | Yes | No |
| `LocalSvg` (an `.svg` asset by `require`) | Yes | No |
| Touch on shapes (`onPress` on a `Path`) | Yes, through its responder code | Yes ("Touch") |
| Animated props | Reanimated's `useAnimatedProps` | A UI value in the prop (numbers, fill, stroke, transforms) |
| `.svg` files as components | react-native-svg-transformer | No |
| Refs' methods (`getBBox`, `isPointInFill`, `toDataURL`, …) | Yes | No |

## iOS

Not built yet. Elements other than `Svg` have the same native names on iOS, and the UI-value
path is shared C++. `Svg` needs a platform switch (`RNSVGSvgView` on iOS, not
`RNSVGSvgViewAndroid`). Touch on shapes would use the same `responsible` flag and
`RNSVGSvgView`'s `hitTest`; unchecked.
