import { createEffect, createSignal, untrack } from "solid-js";
import { Pressable, View, type Style } from "@vipierozan99/solid-native-core";
import { createUIMemo, createUIValue, interpolate, toJS, withSpring, type SpringConfig, type UIValue } from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import type { JSX, NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";

/**
 * A bottom sheet (docs/bottom-sheet.md): it rests at snap points, follows the finger, and on
 * release springs to the snap point its velocity is heading for, all on the UI thread. JS hears
 * only the index it settles on. Its API follows @gorhom/bottom-sheet's main props.
 */

/** A sheet height: dp, or a percentage of the container's height. */
export type SnapPoint = number | `${number}%`;

export interface BottomSheetHandle {
  /** Springs to snap point `index` (-1 closes). */
  snapToIndex(index: number): void;
  /** To the highest snap point. */
  expand(): void;
  /** To the lowest snap point. */
  collapse(): void;
  close(): void;
  /** The sheet's top, from the container's top (UI thread). */
  readonly position: UIValue<number>;
  /** Where it is between snap points, fractional while moving: -1 closed, 0 the first (UI thread). */
  readonly animatedIndex: () => number;
}

export interface BottomSheetProps {
  /** Heights it rests at, lowest first. */
  snapPoints: readonly SnapPoint[];
  /** The snap point it starts at; -1 starts closed. Defaults to 0. */
  index?: number;
  /** It settled on a snap point (-1: closed). */
  onChange?: (index: number) => void;
  /** Dragging it down past its lowest snap point closes it. */
  enablePanDownToClose?: boolean;
  /** Whether dragging moves it at all. Defaults to true. */
  enablePanDownGesture?: boolean;
  /**
   * A dimming backdrop behind it, which closes it when tapped. It fades in between the snap
   * points `disappearsOnIndex` (default 0) and `appearsOnIndex` (default 1; 0 with one snap point).
   */
  backdrop?: boolean | BackdropConfig;
  /** The grabber at its top. Defaults to true. */
  handle?: boolean;
  /** The sheet's style (background, corners, padding). */
  style?: Style;
  handleIndicatorStyle?: Style;
  /** The spring it moves with. */
  animationConfig?: SpringConfig;
  /** Gets the handle: a callback, or (`ref={sheet}`) a variable. */
  ref?: BottomSheetHandle | ((handle: BottomSheetHandle) => void);
  testID?: string;
  children?: JSX.Element;
}

export interface BackdropConfig {
  /** Its opacity when fully shown. Defaults to 0.5. */
  opacity?: number;
  appearsOnIndex?: number;
  disappearsOnIndex?: number;
  /** What a tap on it does. Defaults to `close`. */
  pressBehavior?: "close" | "collapse" | "none";
  style?: Style;
}

const SPRING: SpringConfig = { damping: 50, stiffness: 500, mass: 0.3, overshootClamping: true };
/** Below the container, beyond any position: where the sheet waits for the first layout. */
const AWAY = 100_000;
/** Extra sheet under the container's bottom, seen when it's pulled past its top snap point. */
const OVERDRAG = 200;

export function BottomSheet(props: BottomSheetProps): JSX.Element {
  const initial = untrack(() => props.index ?? 0);
  const [height, setHeight] = createSignal(0);
  // The highest snap point's height: the sheet's own, plus what's under the container's bottom.
  const [sheetHeight, setSheetHeight] = createSignal(0);
  // Snap positions (the sheet's top, from the container's top), highest snap point last.
  const positions = createUIValue<number[]>([]);
  const container = createUIValue(0);
  const y = createUIValue(AWAY);
  const snap = createUIValue(initial);
  const from = createUIValue(0);
  const settled = toJS(snap, initial);

  const spring = () => ({ ...SPRING, ...props.animationConfig });
  // Read by the worklets below: plain values, captured when they're made.
  const closable = untrack(() => props.enablePanDownToClose === true);
  const config = untrack(spring);

  const to = (index: number, velocity: number, config: SpringConfig) => {
    "worklet";
    const all = positions();
    if (all.length === 0) return;
    const i = Math.max(-1, Math.min(index, all.length - 1));
    snap.set(i);
    y.set(withSpring(i < 0 ? container() : all[i]!, { ...config, velocity }));
  };

  // The positions and container height again, for snapping from JS, which can't read UI values.
  let jsPositions: number[] = [];
  const snapFromJS = (index: number) => {
    if (jsPositions.length === 0) return;
    const i = Math.max(-1, Math.min(index, jsPositions.length - 1));
    snap.set(i);
    y.set(withSpring(i < 0 ? untrack(height) : jsPositions[i]!, spring()));
  };

  const animatedIndex = createUIMemo(() => {
    const all = positions();
    if (all.length === 0) return -1;
    const at = y();
    if (at >= all[0]!) return interpolate(at, [all[0]!, container()], [0, -1], "clamp");
    for (let i = 1; i < all.length; i++) {
      if (at >= all[i]!) return interpolate(at, [all[i]!, all[i - 1]!], [i, i - 1]);
    }
    return all.length - 1;
  });

  const onLayout = (event: NativeSyntheticEvent) => {
    const h = (event.nativeEvent as { layout: { height: number } }).layout.height;
    if (h === untrack(height)) return;
    setHeight(h);
    const all = props.snapPoints.map((point) => {
      const size = typeof point === "number" ? point : (parseFloat(point) / 100) * h;
      return Math.max(0, h - size);
    });
    positions.set(all);
    jsPositions = all;
    setSheetHeight(h - Math.min(...all));
    container.set(h);
    // Where it should be, at once: the first layout, or a new container size.
    const i = untrack(() => settled() ?? initial);
    y.set(i < 0 ? h : all[Math.min(i, all.length - 1)]!);
  };

  const drag = createPanGesture({
    activeOffsetY: [-10, 10],
    failOffsetX: [-10, 10],
    get enabled() {
      return props.enablePanDownGesture !== false;
    },
    onActivate: () => {
      "worklet";
      from.set(y());
      // Caught mid-spring: hold it where it is.
      y.set(y());
    },
    onUpdate: (event) => {
      "worklet";
      const all = positions();
      if (all.length === 0) return;
      const top = all[all.length - 1]!;
      const bottom = closable ? container() : all[0]!;
      const raw = from() + event.translationY;
      // Past the top snap point it resists: a third of the finger's travel.
      y.set(raw < top ? top - (top - raw) / 3 : Math.min(raw, bottom));
    },
    onDeactivate: (event) => {
      "worklet";
      const all = positions();
      if (all.length === 0) return;
      // Where it's heading: 150 ms more at the release velocity.
      const projected = y() + event.velocityY * 0.15;
      let best = 0;
      for (let i = 1; i < all.length; i++) {
        if (Math.abs(all[i]! - projected) < Math.abs(all[best]! - projected)) best = i;
      }
      if (closable && Math.abs(container() - projected) < Math.abs(all[best]! - projected)) best = -1;
      to(best, event.velocityY, config);
    },
  });

  const handle: BottomSheetHandle = {
    snapToIndex: snapFromJS,
    expand: () => snapFromJS(props.snapPoints.length - 1),
    collapse: () => snapFromJS(0),
    close: () => snapFromJS(-1),
    position: y,
    animatedIndex,
  };
  // Read once, untracked: `ref={handle}` is a getter the compiler made.
  const ref = untrack(() => props.ref);
  if (typeof ref === "function") ref(handle);

  let last = initial;
  createEffect(
    () => settled(),
    (index) => {
      if (index === undefined || index === last) return;
      last = index;
      props.onChange?.(index);
    },
  );

  const backdrop = () => {
    const b = props.backdrop;
    if (!b) return null;
    return b === true ? {} : b;
  };
  const appearsOn = () => backdrop()?.appearsOnIndex ?? (props.snapPoints.length > 1 ? 1 : 0);
  const disappearsOn = () => backdrop()?.disappearsOnIndex ?? (props.snapPoints.length > 1 ? 0 : -1);
  const dimFrom = untrack(disappearsOn);
  const dimTo = untrack(appearsOn);
  const dimMax = untrack(() => backdrop()?.opacity ?? 0.5);
  const dim = createUIMemo(() => interpolate(animatedIndex(), [dimFrom, dimTo], [0, dimMax], "clamp"));
  const pressBackdrop = () => {
    const behavior = backdrop()?.pressBehavior ?? "close";
    if (behavior === "close") handle.close();
    else if (behavior === "collapse") handle.collapse();
  };

  return (
    <View
      testID={props.testID}
      pointerEvents="box-none"
      onLayout={onLayout}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    >
      {backdrop() && (
        <Pressable
          testID={props.testID && `${props.testID}-backdrop`}
          onPress={pressBackdrop}
          pointerEvents={(settled() ?? -1) > disappearsOn() ? "auto" : "none"}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        >
          <View style={[{ flex: 1, backgroundColor: "black" }, backdrop()!.style, { opacity: dim }]} />
        </Pressable>
      )}
      <GestureDetector gesture={drag}>
        <View
          testID={props.testID && `${props.testID}-sheet`}
          style={[
            {
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              height: sheetHeight() + OVERDRAG,
              paddingBottom: OVERDRAG,
              borderTopLeftRadius: 16,
              borderTopRightRadius: 16,
              backgroundColor: "white",
              elevation: 12,
            },
            props.style,
            { transform: [{ translateY: y }] },
          ]}
        >
          {props.handle !== false && (
            <View style={{ paddingVertical: 10, alignItems: "center" }}>
              <View style={[{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#cbd5e0" }, props.handleIndicatorStyle]} />
            </View>
          )}
          {props.children}
        </View>
      </GestureDetector>
    </View>
  );
}
