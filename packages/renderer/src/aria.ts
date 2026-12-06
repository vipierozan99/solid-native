/**
 * The web-style accessibility props (`aria-*`, `id`, `tabIndex`), as native's: RN maps them in
 * JS in each of View, Text, Image and TextInput, the same way; here once, for every host node.
 * An aria prop wins over the native prop it stands for, which comes back when the aria prop goes.
 */

/** aria props that are one native prop. */
const DIRECT: Record<string, string> = {
  "aria-label": "accessibilityLabel",
  "aria-labelledby": "accessibilityLabelledBy",
  "aria-live": "accessibilityLiveRegion",
  id: "nativeID",
  tabIndex: "focusable",
};

/** aria props that are a key of `accessibilityState`. */
const STATE: Record<string, string> = {
  "aria-busy": "busy",
  "aria-checked": "checked",
  "aria-disabled": "disabled",
  "aria-expanded": "expanded",
  "aria-selected": "selected",
};

/** aria props that are a key of `accessibilityValue`. */
const VALUE: Record<string, string> = {
  "aria-valuemax": "max",
  "aria-valuemin": "min",
  "aria-valuenow": "now",
  "aria-valuetext": "text",
};

/** The native props aria props stand for. */
const TARGETS = new Set([
  ...Object.values(DIRECT),
  "accessibilityElementsHidden",
  "importantForAccessibility",
  "accessibilityState",
  "accessibilityValue",
]);

/** A node's aria props, and its own values of the native props they stand for. */
export interface AriaState {
  aria: Record<string, unknown>;
  own: Record<string, unknown>;
}

export function isAriaProp(name: string): boolean {
  return name in DIRECT || name in STATE || name in VALUE || name === "aria-hidden";
}

/** Whether `name` is a native prop an aria prop can stand for. */
export function isAriaTarget(name: string): boolean {
  return TARGETS.has(name);
}

function targets(name: string): string[] {
  if (name in STATE) return ["accessibilityState"];
  if (name in VALUE) return ["accessibilityValue"];
  if (name === "aria-hidden") return ["accessibilityElementsHidden", "importantForAccessibility"];
  return [DIRECT[name]!];
}

function merge(keys: Record<string, string>, aria: Record<string, unknown>, own: unknown): unknown {
  let out: Record<string, unknown> | null = null;
  for (const name in keys) {
    if (aria[name] == null) continue;
    out ??= { ...(own as Record<string, unknown> | undefined) };
    out[keys[name]!] = aria[name];
  }
  return out ?? own;
}

/** The value native gets for `target`. */
function resolve({ aria, own }: AriaState, target: string): unknown {
  switch (target) {
    case "accessibilityLabel":
      return aria["aria-label"] ?? own[target];
    case "accessibilityLabelledBy": {
      const v = aria["aria-labelledby"];
      if (v == null) return own[target];
      return typeof v === "string" ? v.split(/\s*,\s*/g) : v;
    }
    case "accessibilityLiveRegion": {
      const v = aria["aria-live"];
      if (v == null) return own[target];
      return v === "off" ? "none" : v;
    }
    case "accessibilityElementsHidden":
      return aria["aria-hidden"] ?? own[target];
    case "importantForAccessibility":
      return aria["aria-hidden"] === true ? "no-hide-descendants" : own[target];
    case "nativeID":
      return aria.id ?? own[target];
    case "focusable":
      return aria.tabIndex == null ? own[target] : !aria.tabIndex;
    case "accessibilityState":
      return merge(STATE, aria, own[target]);
    case "accessibilityValue":
      return merge(VALUE, aria, own[target]);
  }
  return own[target];
}

/**
 * Sets aria prop or native target `name` on a node with aria state `state`, through `set` (the
 * native prop path) for each native prop that changes.
 */
export function setAria(
  state: AriaState,
  name: string,
  value: unknown,
  set: (target: string, value: unknown) => void,
): void {
  if (isAriaProp(name)) {
    if (value == null) delete state.aria[name];
    else state.aria[name] = value;
    for (const target of targets(name)) set(target, resolve(state, target));
  } else {
    if (value == null) delete state.own[name];
    else state.own[name] = value;
    set(name, resolve(state, name));
  }
}

/** A node's first aria state, holding the native props it already has. */
export function ariaState(nativeProps: Record<string, unknown>): AriaState {
  const own: Record<string, unknown> = {};
  for (const target of TARGETS) if (target in nativeProps) own[target] = nativeProps[target];
  return { aria: {}, own };
}
