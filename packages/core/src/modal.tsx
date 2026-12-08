import { Show } from "solid-js";
import { createElement, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { GestureHandlerRootView } from "@vipierozan99/solid-native-gestures";
import { forward } from "./forward";
import { applyProps, View, type Style, type ViewProps } from "./index";

export interface ModalProps extends ViewProps {
  /** Shown while true. Default true, as in RN. */
  visible?: boolean;
  /** `slide` (up from the bottom), `fade`, or `none`. Default `none`. */
  animationType?: "none" | "slide" | "fade";
  /** Leaves what's behind visible: the content gets no background. */
  transparent?: boolean;
  /** The content's background when not transparent. Default white. */
  backdropColor?: string;
  /**
   * Android's Back (and iOS's swipe down on a sheet) asks to close: hide it here. Without it,
   * Back does nothing while the modal is up.
   */
  onRequestClose?: () => void;
  onShow?: () => void;
  /** iOS: after it's gone. */
  onDismiss?: () => void;
  /** Android: draw under the status bar / the navigation bar. */
  statusBarTranslucent?: boolean;
  navigationBarTranslucent?: boolean;
  hardwareAccelerated?: boolean;
  /** iOS: how it's presented. Default `fullScreen` (`overFullScreen` when transparent). */
  presentationStyle?: "fullScreen" | "pageSheet" | "formSheet" | "overFullScreen";
  supportedOrientations?: readonly ("portrait" | "portrait-upside-down" | "landscape" | "landscape-left" | "landscape-right")[];
  onOrientationChange?: (event: NativeSyntheticEvent<{ orientation: "portrait" | "landscape" }>) => void;
}

let nextIdentifier = 1;

/**
 * RN's `Modal` (`RCTModalHostView`): content in a window of its own, over the app, sized to the
 * screen by native. It exists only while `visible`: hiding it unmounts its content, as in RN on
 * Android. `style` is the content view's (default: white, filling the screen).
 */
export function Modal(props: ModalProps): JSX.Element {
  return (
    <Show when={props.visible !== false}>
      <ModalHost {...props} />
    </Show>
  );
}

function ModalHost(props: ModalProps): JSX.Element {
  const node = createElement("RCTModalHostView");
  const identifier = nextIdentifier++;
  applyProps(
    node,
    forward(props, OWN, {
      identifier,
      visible: true,
      get animationType() {
        return props.animationType ?? "none";
      },
      get presentationStyle() {
        return props.presentationStyle ?? (props.transparent ? "overFullScreen" : "fullScreen");
      },
      style: MODAL,
      // A window of its own: on Android, gestures inside need their own root view.
      get children() {
        return GestureHandlerRootView({ get children() { return content(); } });
      },
    }) as ViewProps,
  );
  return node;

  function content(): JSX.Element {
    return View({
      collapsable: false,
      get style(): Style {
        return [CONTAINER, props.style, props.transparent ? { backgroundColor: "transparent" } : props.backdropColor ? { backgroundColor: props.backdropColor } : null];
      },
      get children() {
        return props.children;
      },
    });
  }
}

const OWN = new Set(["visible", "animationType", "presentationStyle", "backdropColor", "style", "children"]);
const MODAL = { position: "absolute" };
const CONTAINER = { left: 0, top: 0, flex: 1, backgroundColor: "white" };
