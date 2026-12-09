import { createContext, getOwner, useContext, type Accessor, type Context } from "solid-js";

/**
 * A navigator's context, for its hook: an error that says why when there's none (no owner: a
 * handler or after an `await`; or no navigator around).
 */
export function navigatorContext<T>(context: Context<T | null>, hook: string, where: string): T {
  if (!getOwner()) {
    throw new Error(
      `${hook} was called with no owner (in an event handler, a timer, or after an await): it reads the component's context. Call it in the component's body and keep what it returns: const nav = ${hook}();`,
    );
  }
  const value = useContext(context);
  if (!value) throw new Error(`${hook} must be called inside ${where}.`);
  return value;
}
/**
 * Set by a tab for its content: registers a listener for the tab's item being tapped while it's
 * selected. The nearest stack inside pops to its first screen (`TabOptions.popToTopOnReselect`);
 * it hides the context from the stacks inside its own screens.
 */
export const TabReselectContext = createContext<((listener: () => void) => void) | null>(null);

/**
 * Whether the screen around a navigator is focused: a navigator's screen is focused when it's
 * its navigator's current one and this is true (a stack in an unselected tab has none focused).
 */
export const FocusContext = createContext<Accessor<boolean>>(() => true);
