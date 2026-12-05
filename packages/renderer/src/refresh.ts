import { createMemo, createSignal, Errored, getOwner, OBSERVE, untrack, type Accessor } from "solid-js";
import { reportRenderError } from "./dev-errors";
import type { JSX } from "./jsx-runtime";

/**
 * Fast refresh for Solid, on Metro's own HMR (docs/dx.md). Metro's module system drives it as
 * it drives React Refresh:
 * - It calls `register(export, id)` for every export of every module after the module runs,
 *   so we learn each component's id, and its new version after an edit.
 * - On an edit it decides, through `isLikelyComponentType`, whether the edited module can be
 *   swapped in place: a module that exports only components can. Otherwise it walks up to the
 *   importers and, if none qualifies, asks for a full reload (`performFullRefresh`).
 * - After re-running the modules it calls `performReactRefresh`.
 *
 * Where a registered component is rendered (`createComponent` in ./renderer), it renders
 * through a memo that reads its family's version. A refresh bumps the versions of the families
 * that got a new function, and those memos render the new one. State inside the swapped
 * component starts over; state above it (in its parents, in modules that weren't edited) is
 * kept.
 */

interface Family {
  current: (props: never) => JSX.Element;
  /** Created when the family first renders: register() runs as modules load, solid-js's own included, so it can't call into Solid. */
  version?: Accessor<number>;
  bump?: () => void;
}

/** Set by installRefresh(): until then createComponent doesn't look components up. */
export const hot = { enabled: false };

const families = new Map<string, Family>();
const familyOf = new WeakMap<object, Family>();
const pending = new Set<Family>();

/** The family of a component Metro registered, if any. */
export function refreshFamily(type: unknown): Family | undefined {
  return typeof type === "function" ? familyOf.get(type) : undefined;
}

/** Renders `family`'s current component with `props`, again whenever it gets a new one. */
export function renderHot(
  family: Family,
  props: object,
  render: (Comp: (props: never) => JSX.Element, props: object) => JSX.Element,
): JSX.Element {
  if (!family.version) {
    const [version, setVersion] = createSignal(0);
    family.version = version;
    family.bump = () => setVersion((v) => v + 1);
  }
  const version = family.version;
  const view = createMemo(() => {
    version();
    const Comp = family.current;
    // An edit that throws blanks this component and shows the overlay, instead of halting
    // Solid; the next edit (or the errors clearing) renders it again.
    return untrack(() => devBoundary(() => render(Comp, props)));
  });
  return view as unknown as JSX.Element;
}

/**
 * A render error boundary for dev: reports what it catches to the overlay and renders nothing.
 *
 * Every hot component gets one, Solid Native's own (`Text`, `View`) included, so one sits
 * between nearly any read and the app's own `<Errored>`. It hands what it catches on to the
 * app's boundary when there is one above it: the app's fallback shows, as in a release build,
 * where these boundaries don't exist.
 */
export function devBoundary(render: () => JSX.Element): JSX.Element {
  const owner = getOwner();
  return Errored({
    fallback: (error: () => unknown, retry: () => void) => {
      // The app's boundaries are components (`<Errored>` in the owner path); these aren't.
      if (owner && OBSERVE?.ownerPath(owner)?.includes("<Errored>")) throw untrack(error);
      reportRenderError(untrack(error), retry);
      return undefined;
    },
    get children() {
      return render();
    },
  } as never) as JSX.Element;
}

export const refreshRuntime = {
  register(type: unknown, id: string): void {
    if (typeof type !== "function") return;
    let family = families.get(id);
    if (!family) {
      family = { current: type as Family["current"] };
      families.set(id, family);
    } else if (family.current !== type) {
      family.current = type as Family["current"];
      pending.add(family);
    }
    familyOf.set(type, family);
  },

  /** A function named like a component: capitalized. */
  isLikelyComponentType(value: unknown): boolean {
    return typeof value === "function" && /^[A-Z]/.test(value.name);
  },

  getFamilyByType(type: unknown): Family | undefined {
    return refreshFamily(type);
  },

  performReactRefresh(): void {
    const updated = [...pending];
    pending.clear();
    for (const family of updated) family.bump?.();
  },

  performFullRefresh(reason: string): void {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const DevSettings = require("react-native/Libraries/Utilities/DevSettings").default as { reload(reason?: string): void };
    DevSettings.reload(reason);
  },
};

/** Makes Metro's module system use `refreshRuntime` (dev only; ./setup.ts). */
export function installRefresh(): void {
  const global = globalThis as Record<string, unknown>;
  const prefix = (global.__METRO_GLOBAL_PREFIX__ as string | undefined) ?? "";
  global[prefix + "__ReactRefresh"] = refreshRuntime;
  hot.enabled = true;
}
