// The soft keyboard as UI values (docs/animated.md, "Keyboard"): its height and progress on every
// frame of its animation, from react-native-keyboard-controller's native view. Only the native
// view is used; its JS (React and Reanimated) isn't.
import { createContext, createSignal, omit, useContext } from "solid-js";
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

interface Keyboard {
  height: UIMemo<number>;
  progress: UIMemo<number>;
}

const KeyboardContext = createContext<Keyboard | null>(null);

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
 * Tracks the soft keyboard for everything below it: `keyboardHeight()` and
 * `keyboardProgress()` follow it frame by frame on the UI thread, and core's
 * `KeyboardAvoidingView` moves with it. Put one at the root, around the app (it's a view,
 * flex 1).
 */
export function KeyboardProvider(props: KeyboardProviderProps): JSX.Element {
  const height = createUIValue(0);
  const progress = createUIValue(0);
  const move = (event: KeyboardMoveEvent) => {
    "worklet";
    height.set(event.height);
    progress.set(event.progress);
  };
  // Read-only views of the two values. This package's own worklets are marked by hand: its Babel
  // plugin only recognizes `createUIMemo` imported from "@solid-native/animated".
  const keyboard: Keyboard = {
    height: createUIMemo(() => {
      "worklet";
      return height();
    }),
    progress: createUIMemo(() => {
      "worklet";
      return progress();
    }),
  };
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
      <KeyboardContext value={keyboard}>
        <KeyboardAvoidingContext value={(avoiding: KeyboardAvoidingViewProps) => AvoidingView(avoiding, keyboard)}>
          {props.children}
        </KeyboardAvoidingContext>
      </KeyboardContext>
    </KeyboardControllerView>
  );
}

const FILL = { flex: 1 } as const;

function nearest(): Keyboard {
  const keyboard = useContext(KeyboardContext);
  if (!keyboard) throw new Error("keyboardHeight() and keyboardProgress() need a KeyboardProvider above them.");
  return keyboard;
}

/**
 * The keyboard's height on the UI thread, in dp: 0 when hidden, and every value in between as
 * it moves. A UI memo, so it goes straight into styles (`translateY`, `paddingBottom`) and other
 * memos. Call it while a component below a `KeyboardProvider` is created.
 */
export function keyboardHeight(): UIMemo<number> {
  return nearest().height;
}

/** How far the keyboard is shown, 0 to 1, on the UI thread. See `keyboardHeight`. */
export function keyboardProgress(): UIMemo<number> {
  return nearest().progress;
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
  const covered = createUIMemo(() => {
    "worklet";
    return enabledUI() ? Math.max(0, keyboard.height() - gapUI() - offsetUI()) : 0;
  });
  const lift = createUIMemo(() => {
    "worklet";
    return -covered();
  });
  // `height` moves the view's own bottom: measure only while nothing is covered.
  const open = toJS(
    createUIMemo(() => {
      "worklet";
      return covered() > 0;
    }),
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
