// The soft keyboard as UI values (docs/animated.md, "Keyboard"): its height and progress on every
// frame of its animation, from react-native-keyboard-controller's native view. Only the native
// view is used; its JS (React and Reanimated) isn't.
import { createRoot, createSignal, omit, onCleanup, runWithOwner } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import type { HostNode, JSX } from "@solid-native/renderer";
import {
  KeyboardAvoidingContext,
  nativeComponent,
  View,
  windowDimensions,
  type KeyboardAvoidingViewProps,
  type NativeSyntheticEvent,
  type Style,
} from "@solid-native/core";
import { createUIMemo, createUIValue, toJS, toUI, type UIMemo } from "./core";

/** A keyboard frame, as native sends it. */
interface KeyboardMoveEvent {
  /** How much of the window's bottom it covers, in dp. */
  height: number;
  /** 0 hidden, 1 shown. */
  progress: number;
  duration: number;
  /** The focused input's tag, or -1. */
  target: number;
}

type MoveHandler = (event: KeyboardMoveEvent) => void;

const KeyboardControllerView = nativeComponent<{
  enabled?: boolean;
  statusBarTranslucent?: boolean;
  navigationBarTranslucent?: boolean;
  preserveEdgeToEdge?: boolean;
  onKeyboardMoveStartUI?: MoveHandler;
  onKeyboardMoveUI?: MoveHandler;
  onKeyboardMoveEndUI?: MoveHandler;
  onKeyboardMoveInteractiveUI?: MoveHandler;
}>("KeyboardControllerView");

const NativeGestureArea = nativeComponent<{
  interpolator?: "linear" | "ios";
  showOnSwipeUp?: boolean;
  enableSwipeToDismiss?: boolean;
  offset?: number;
  textInputNativeID?: string;
}>("KeyboardGestureArea");

export interface KeyboardGestureAreaProps {
  /**
   * How the keyboard follows the finger: `"ios"` (default) moves it only once the finger reaches
   * it, as iOS's interactive dismissal does; `"linear"` moves it with any drag in the area.
   */
  interpolator?: "linear" | "ios";
  /** Default true: dragging down closes the keyboard, flung shut or open on release. */
  enableSwipeToDismiss?: boolean;
  /** Swiping up in the area opens the keyboard (for the focused input). Default false. */
  showOnSwipeUp?: boolean;
  /** Dp above the keyboard where the finger already starts moving it (the composer's height). */
  offset?: number;
  /** Only while the input with this `nativeID` is focused. */
  textInputNativeID?: string;
  style?: Style;
  testID?: string;
  children?: JSX.Element;
}

/**
 * Drags the keyboard with the finger on Android 11+ (react-native-keyboard-controller's native
 * view): swipe down over its children (a chat's list) to close the keyboard, as iOS's
 * `keyboardDismissMode="interactive"` does. It only watches touches, so its children scroll and
 * press as usual. `keyboardHeight()` and the avoiding view follow the drag. Below a
 * `KeyboardProvider`. On iOS, a scroll view's own `keyboardDismissMode="interactive"` does it.
 */
export function KeyboardGestureArea(props: KeyboardGestureAreaProps): JSX.Element {
  return (
    <NativeGestureArea
      style={props.style}
      testID={props.testID}
      interpolator={props.interpolator ?? "ios"}
      enableSwipeToDismiss={props.enableSwipeToDismiss !== false}
      showOnSwipeUp={props.showOnSwipeUp === true}
      offset={props.offset}
      textInputNativeID={props.textInputNativeID}
    >
      {props.children}
    </NativeGestureArea>
  );
}

interface Keyboard {
  height: UIMemo<number>;
  progress: UIMemo<number>;
}

// The keyboard is one per app, so its values are too: made on first use, in a root that's never
// disposed (they live with the app; docs/dx.md, "Owners"). Detached: Solid 2 disposes a root made
// under an owner with it, which would be whatever component first asked. A provider only mounts
// the native view that feeds them. So `keyboardHeight()` works anywhere: in a handler, after an
// `await`.
let keyboard: (Keyboard & { move: MoveHandler }) | undefined;

function values(): Keyboard & { move: MoveHandler } {
  keyboard ??= runWithOwner(null, () => createRoot(() => {
    const height = createUIValue(0);
    const progress = createUIValue(0);
    // Marked by hand: the provider passes it on from this object, where the plugin can't see it.
    const move = (event: KeyboardMoveEvent) => {
      "worklet";
      height.set(event.height);
      progress.set(event.progress);
    };
    // Read-only views of the two values; the Babel plugin makes these functions worklets.
    return { height: createUIMemo(() => height()), progress: createUIMemo(() => progress()), move };
  }));
  return keyboard;
}
let providers = 0;

export interface KeyboardProviderProps {
  /** Default true. Off, the values stay where they are and native stops tracking. */
  enabled?: boolean;
  /**
   * Whether the app draws behind the system bars (edge to edge). Default true, as RN 0.88 apps
   * do on Android; native would otherwise change the window's insets handling.
   */
  edgeToEdge?: boolean;
  children?: JSX.Element;
}

/**
 * Mounts the native view that tracks the soft keyboard: `keyboardHeight()` and
 * `keyboardProgress()` follow it frame by frame on the UI thread, and core's
 * `KeyboardAvoidingView` below it moves with it. Put one at the root, around the app (it's a
 * view, flex 1).
 */
export function KeyboardProvider(props: KeyboardProviderProps): JSX.Element {
  const keyboard = values();
  const move = keyboard.move;
  providers++;
  onCleanup(() => providers--);
  const edgeToEdge = () => props.edgeToEdge !== false;
  // As the library's provider does: Android sends every frame (`Move`), the last one (`End`)
  // and a drag's (`Interactive`); iOS sends where the keyboard is going (`Start`) and a drag's.
  const android = Platform.OS === "android";
  return (
    <KeyboardControllerView
      style={FILL}
      enabled={props.enabled !== false}
      statusBarTranslucent={edgeToEdge()}
      navigationBarTranslucent={edgeToEdge()}
      preserveEdgeToEdge={edgeToEdge()}
      onKeyboardMoveStartUI={android ? undefined : move}
      onKeyboardMoveUI={android ? move : undefined}
      onKeyboardMoveEndUI={android ? move : undefined}
      onKeyboardMoveInteractiveUI={move}
    >
      <KeyboardAvoidingContext value={(avoiding: KeyboardAvoidingViewProps) => AvoidingView(avoiding, keyboard)}>
        {props.children}
      </KeyboardAvoidingContext>
    </KeyboardControllerView>
  );
}

const FILL = { flex: 1 } as const;

declare const __DEV__: boolean | undefined;
let warned = false;

function current(): Keyboard {
  const keyboard = values();
  if (providers === 0 && !warned && typeof __DEV__ !== "undefined" && __DEV__) {
    warned = true;
    console.warn("@solid-native/animated: keyboardHeight() and keyboardProgress() stay 0 until a KeyboardProvider is mounted. Put one at the root of the app.");
  }
  return keyboard;
}

/**
 * The keyboard's height on the UI thread, in dp: 0 when hidden, and every value in between as
 * it moves. A UI memo, so it goes straight into styles (`translateY`, `paddingBottom`) and other
 * memos. The same value everywhere; a mounted `KeyboardProvider` feeds it.
 */
export function keyboardHeight(): UIMemo<number> {
  return current().height;
}

/** How far the keyboard is shown, 0 to 1, on the UI thread. See `keyboardHeight`. */
export function keyboardProgress(): UIMemo<number> {
  return current().progress;
}

/**
 * Core's `KeyboardAvoidingView` below a provider: the part of it the keyboard covers is a UI
 * memo, so it pads, shrinks or moves on every keyboard frame, without JS.
 */
function AvoidingView(props: KeyboardAvoidingViewProps, keyboard: Keyboard): JSX.Element {
  // How far the view's bottom is above the window's: measured in JS, as its layout changes.
  const [gap, setGap] = createSignal(0);
  const gapUI = toUI(gap);
  const offsetUI = toUI(() => props.keyboardVerticalOffset ?? 0);
  const enabledUI = toUI(() => props.enabled !== false);
  const covered = createUIMemo(() => enabledUI() ? Math.max(0, keyboard.height() - gapUI() - offsetUI()) : 0);
  const lift = createUIMemo(() => -covered());
  // `height` moves the view's own bottom: measure only while nothing is covered.
  const open = toJS(
    createUIMemo(() => covered() > 0),
    false,
  );

  let node: HostNode | undefined;
  const measure = () => {
    if (props.behavior === "height" && open()) return;
    node?.measure((_x, _y, _width, height, _pageX, pageY) => setGap(Math.max(0, windowDimensions().height - (pageY + height))));
  };

  const style = (): Style => {
    if (props.behavior === "padding") return [props.style, { paddingBottom: covered }];
    // Shrinks it within its parent's layout, as setting its height would, without measuring it.
    if (props.behavior === "height") return [props.style, { marginBottom: covered }];
    return props.style;
  };

  return (
    <View
      {...omit(props, "behavior", "keyboardVerticalOffset", "enabled", "contentContainerStyle", "style", "ref", "onLayout", "children")}
      ref={(n: HostNode) => {
        node = n;
        (props.ref as ((n: HostNode) => void) | undefined)?.(n);
      }}
      style={style()}
      onLayout={(event: NativeSyntheticEvent) => {
        measure();
        (props.onLayout as ((event: NativeSyntheticEvent) => void) | undefined)?.(event);
      }}
    >
      {props.behavior === "position" ? (
        <View style={[props.contentContainerStyle, { transform: [{ translateY: lift }] }]}>{props.children}</View>
      ) : (
        props.children
      )}
    </View>
  );
}
