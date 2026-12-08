import { createRenderEffect } from "solid-js";
import { View } from "@vipierozan99/solid-native-core";
import { setFrozen, type HostNode, type JSX } from "@vipierozan99/solid-native-renderer";

/**
 * A screen's content, frozen while `frozen()` (the `freezeOnBlur` option, docs/navigation.md
 * "Hidden screens"): what changes in it waits on the JS side, and native gets it all when it's
 * unfrozen, in the same commit that shows it. A view of its own, inside the screen's native
 * view, so the screen's own props (a tab's badge, the drawer's `display`) still go out.
 */
export function Freeze(props: { frozen: () => boolean; children: JSX.Element }): JSX.Element {
  let node: HostNode | undefined;
  const view = (
    <View ref={(n: HostNode) => (node = n)} style={FILL}>
      {props.children}
    </View>
  );
  // After the view: a screen can be frozen from the start (a tab that isn't selected).
  createRenderEffect(props.frozen, (frozen) => {
    if (node) setFrozen(node, frozen);
  });
  return view;
}

const FILL = { flex: 1 } as const;
