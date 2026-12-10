# Skia

`@vipierozan99/solid-native-skia` draws with Skia on react-native-skia's native view, with Solid
components in place of react-native-skia's React ones. This page covers setup, when to pick it
over SVG, the elements, animating, testing, and how it compares with react-native-skia on React.
The app installs `@shopify/react-native-skia` 2.14 for its native code; this package doesn't load
its React code. The demo is the example's "Skia" screen (`--es screen skia`).

```tsx
import { Blur, Canvas, Circle, Group, LinearGradient, RoundedRect, vec } from "@vipierozan99/solid-native-skia";

<Canvas style={{ width: 200, height: 100 }}>
  <RoundedRect x={0} y={0} width={120} height={100} r={16}>
    <LinearGradient start={vec(0, 0)} end={vec(120, 0)} colors={["#38a169", "#805ad5"]} />
  </RoundedRect>
  <Group opacity={0.8}>
    <Circle cx={160} cy={50} r={40} color="#3182ce">
      <Blur blur={4} />
    </Circle>
  </Group>
</Canvas>;
```

Setup: add `@shopify/react-native-skia` (2.14) and `@vipierozan99/solid-native-skia` to the app, then rebuild
the native app so Skia's native code is linked. The app needs `@vipierozan99/solid-native-animated` and
`react-native-worklets` too, as the template has.

## When to use it, and when SVG

react-native-svg (svg.md) is enough for icons, progress rings and small charts. On Android it
draws the whole `<Svg>` into a bitmap on the CPU whenever anything in it changes. Skia records the
drawing once and replays it on the GPU, and an animated value changes only that value. Use Skia
for large or busy canvases, many moving elements, path morphing, charts at 60 to 120 fps, and what
SVG can't draw at all:

- runtime shaders (`Shader` with an SkSL `RuntimeEffect`), noise and gradients of every kind;
- blurs, shadows, morphology, displacement and color matrices, on any drawing, and backdrop
  filters (`BackdropBlur`);
- Lottie animations (`Skottie`), sprites in bulk (`Atlas`), meshes (`Vertices`, `Patch`);
- text with paragraphs, styles and custom fonts (`Paragraph`, `createFonts`), text on a path;
- path operations (trim with `start`/`end`, `interpolatePaths`, booleans with `Skia.Path`).

## What's there

Every element react-native-skia 2.14 has, under its names, with the defaults its components set:

| Kind | Elements |
| --- | --- |
| Groups and paint | `Group` (with `layer`, `clip`, `transform`, paint props), `Paint`, `Mask`, `FitBox` |
| Shapes | `Fill`, `Circle`, `Rect`, `RoundedRect`, `DiffRect`, `Oval`, `Line`, `Points`, `Path`, `Vertices`, `Patch`, `Atlas`, `Box`, `BoxShadow`, `Image`, `ImageSVG`, `Picture`, `Skottie` |
| Text | `Text`, `TextPath`, `TextBlob`, `Glyphs`, `Paragraph` |
| Shaders | `Shader`, `ImageShader`, `ColorShader`, `LinearGradient`, `RadialGradient`, `SweepGradient`, `TwoPointConicalGradient`, `Turbulence`, `FractalNoise`, `Blend` |
| Image filters | `Blur`, `Offset`, `Shadow`, `Morphology`, `DisplacementMap`, `RuntimeShader`, `ImageFilter`, `BackdropFilter`, `BackdropBlur` |
| Mask, color and path effects | `BlurMask`, `ColorMatrix` (and `OpacityMatrix`), `BlendColor`, `Lerp`, `LumaColorFilter`, `LinearToSRGBGamma`, `SRGBToLinearGamma`, `DashPathEffect`, `CornerPathEffect`, `DiscretePathEffect`, `Path1DPathEffect`, `Path2DPathEffect`, `Line2DPathEffect`, `SumPathEffect` |

Also from react-native-skia, as it exports them: `Skia` (its API: `Skia.Path.Make()`,
`Skia.Paint()`, `Skia.RuntimeEffect.Make(sksl)`, …), its types and enums, `vec`, `point`, `rect`,
`rrect`, `bounds` and its other vector and rect helpers (`neg`, `add`, `sub`, `dist`, `topLeft`,
…, `center`), `processTransform2d`, `createPicture`, and `interpolatePaths`,
`interpolateVector` (worklets).

Loading, as accessors that are null until loaded (react-native-skia's hooks, as Solid functions):

| react-native-skia | @vipierozan99/solid-native-skia |
| --- | --- |
| `useImage(source)` | `createImage(source)` |
| `useAnimatedImage`, `useTypeface`, `useSVG`, `useData` | `createAnimatedImage`, `createTypeface`, `createSVG`, `createData` |
| `useFont(source, size)` | `createFont(source, size)` |
| `useFonts({ family: [files] })` | `createFonts({ family: [files] })` |
| `matchFont(style)`, `listFontFamilies()` | The same |

A source is `require("./asset.png")`, a URI, or bytes; or an accessor of one, and it loads again
when that changes. `matchFont`'s default family, `"System"`, matches nothing on Android, as in
react-native-skia: name one (`"sans-serif"`, `"serif"`, `"monospace"`).

`Canvas` takes View props (`style`, `onLayout`, `testID`, touch handlers), `debug`, `opaque`,
`androidSurfaceType`, `androidWarmup`, and `ref`, which gets `makeImageSnapshot(rect?)`,
`redraw()` and the native node.

## How it works

A Skia component returns an element (a description), not a native view: only the `Canvas` is one
(`SkiaPictureView`, react-native-skia's Fabric component, found by its `nativeID`). The Canvas
builds react-native-skia's scene graph from its elements (`{ type, props, children }`, its
`sksg` nodes) and records it with react-native-skia's own recorder (`ReanimatedRecorder`, its
`visit`); the native view keeps the recording and replays it on each draw. That's
react-native-skia's own path for a canvas on native, minus its React reconciler.

When a prop read while building changes (a signal), the scene is built and recorded again, and
the view gets the new recording. That's a JS-side cost per change, as a React re-render of the
canvas is in react-native-skia: fine for state changes, not for animation.

Skia's native module installs its JSI API when the package loads (`src/native.ts`, as
react-native-skia's `NativeSetup`, which reaches it through the `react-native` index).

## Animating

A UI value from `@vipierozan99/solid-native-animated` can go in any prop. It then changes on the UI thread,
frame by frame, with no JS and no new recording:

```tsx
const t = createUIValue(0);
t.set(withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1));

<Canvas style={{ width: 200, height: 100 }}>
  <Circle
    cx={createUIMemo(() => 100 + 70 * Math.cos(2 * Math.PI * t()))}
    cy={50}
    r={12}
    color={createUIMemo(() => interpolateColor(t(), [0, 1], ["#e53e3e", "#805ad5"]))}
  />
  <Path path={createUIMemo(() => interpolatePaths(t(), [0, 1], [square, diamond]))} color="green" />
  <Group transform={[{ rotate: angle }]}>…</Group>
</Canvas>;
```

This is react-native-skia's Reanimated support, with UI values in place of shared values. Its
recorder takes any object marked as a shared value (`_isReanimatedSharedValue`) as a variable of
the recording, reading `value`; its native view, given new values for the variables
(`SkiaViewApi.applyUpdates`), updates the recording and redraws. So the Canvas:

1. gives the recorder an object per UI value, with the UI value's current value, read from the UI
   thread (`runOnUISync`) when it records;
2. runs one `createUIEffect` that reads the recording's UI values, and hands them to the view
   whenever they change: in the frame the animation stepped, before it's drawn.

A prop holding UI values inside an array or object (`transform={[{ rotate: angle }]}`) becomes
one UI memo of the whole value, as Skia animates whole props. Skia objects from UI memos (a path
from `interpolatePaths`, or `Skia.Path.Make()` in a worklet) cross between the runtimes through
react-native-skia's worklets serializer, which the package registers.

The example's demo checks it while JS is blocked for 2 s: the dot keeps orbiting and the path
keeps morphing (e2e/skia.e2e.ts).

## Testing

In Node there's no Skia. `@vipierozan99/solid-native-skia/testing` has a fake of its native side:
`installFakeSkia()`, before the package loads, records what canvases draw (the recorder's calls,
with animated values as `{ shared: "variable0", value }`) and the values handed to their views:

```tsx
import { installFakeSkia } from "@vipierozan99/solid-native-skia/testing";
const skia = installFakeSkia(); // in a module imported before @vipierozan99/solid-native-skia

render(() => <Chart />);
expect(skia.recording().calls).toContainEqual(["drawCircle", expect.objectContaining({ r: 5 })]);
expect(skia.values()).toEqual([20]); // after UI frames
```

The Vitest plugin (`@vipierozan99/solid-native-testing/vitest`) skips the package's native setup.

## Compared with react-native-skia on React

| | react-native-skia (React) | @vipierozan99/solid-native-skia |
| --- | --- | --- |
| Elements | All of the above | The same, same names and defaults |
| Animating | Shared values (Reanimated 4) in props | UI values in props; arrays and objects holding them too |
| Re-render on state change | The canvas re-renders and re-records | The scene is rebuilt and re-recorded |
| Hooks (`useImage`, `useFont`, …) | React hooks | `createImage`, `createFont`, … (accessors) |
| `useDerivedValue`, `useClock`, `usePathValue` | Reanimated hooks | `createUIMemo`; a repeating `withTiming` for a clock; a UI memo returning a path |
| `onSize` (a shared value of the canvas's size) | Yes | No: `onLayout` |
| Offscreen drawing (`drawAsImage`, `Offscreen`) | Yes | No element helper; `Skia.Surface` and `createPicture` are there, untried |
| Web (CanvasKit) | Yes | No |
| Gestures | react-native-gesture-handler around the canvas | @vipierozan99/solid-native-gestures around the canvas |
| Skia's WebGPU / Graphite | Optional | Untried |

## iOS

Not built yet, like the rest of iOS. Nothing here is Android-only: the view is
`SkiaPictureView` on iOS too (react-native-skia's codegen `componentProvider`), the native module
and the recorder are its shared C++, and the UI effect runs on the worklets UI runtime there as
here. `androidSurfaceType` and `androidWarmup` do nothing on iOS.
