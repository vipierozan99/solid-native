# Bottom sheet

`@vipierozan99/solid-native-bottom-sheet` is a bottom sheet on `@vipierozan99/solid-native-gestures` and
`@vipierozan99/solid-native-animated`. Its props follow @gorhom/bottom-sheet's main ones. The demo is the example's "Bottom
sheet" screen (`--es screen sheet`).

```tsx
import { BottomSheet, type BottomSheetHandle } from "@vipierozan99/solid-native-bottom-sheet";

let sheet!: BottomSheetHandle;
<View style={{ flex: 1 }}>
  <Screen onOpen={() => sheet.snapToIndex(1)} />
  <BottomSheet snapPoints={[64, 280, "85%"]} enablePanDownToClose backdrop onChange={setIndex} ref={(h) => (sheet = h)}>
    <Text>Contents</Text>
  </BottomSheet>
</View>;
```

The sheet covers its parent (absolute fill) and rests at heights measured from its parent's
bottom.

| Prop | |
| --- | --- |
| `snapPoints` | Heights it rests at, lowest first: dp or `"50%"` of the parent's height |
| `index` | The snap point it starts at (default 0); -1 starts closed |
| `onChange(index)` | It settled on a snap point (-1: closed) |
| `enablePanDownToClose` | Dragging down past the lowest snap point closes it |
| `enablePanDownGesture` | `false`: dragging does nothing |
| `backdrop` | `true` or `{ opacity, appearsOnIndex, disappearsOnIndex, pressBehavior, style }`: dims behind it and closes it when tapped |
| `handle`, `handleIndicatorStyle` | The grabber at its top (shown by default) |
| `style` | The sheet's style; white with rounded top corners by default |
| `animationConfig` | Its spring (`withSpring`'s config) |
| `testID` | Its own; the backdrop and sheet get `<testID>-backdrop` and `<testID>-sheet` |
| `ref(handle)` | `snapToIndex(i)`, `expand()`, `collapse()`, `close()`, `position` (a UI value: its top), `animatedIndex` (a UI memo, fractional while it moves) |

## How it works

The sheet is a view translated by a UI value. A pan gesture's worklets move it with the finger:
past the top snap point a third of the finger's travel. On release they pick the snap point
nearest where it would be 150 ms later at the release velocity, and spring there with that
velocity. The backdrop's opacity is a UI memo of the sheet's position. JS hears only the snap
index (`toJS`), which drives `onChange` and turns the backdrop's touches on and off. Drags and
springs go on while JS is blocked (`apps/example/e2e/kit.e2e.ts`).

The sheet's height is that of its highest snap point, plus 200 dp below the parent's bottom that
shows when it's pulled past the top.

## Not there yet

- Scrollable contents that hand the drag to the sheet at their top (gorhom's
  `BottomSheetScrollView`). A ScrollView inside works but competes with the sheet's pan.
- Sizing to its contents (`enableDynamicSizing`), modal sheets (`BottomSheetModal`), and
  keyboard handling.
- Android's Back closing it: add a `BackHandler` listener that calls `close()`.

## iOS

Unbuilt, as the rest of iOS (CLAUDE.md). Nothing here is platform-specific: a view, a pan
gesture and UI values.
