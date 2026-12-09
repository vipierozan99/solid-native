import { createContext, type Accessor } from "solid-js";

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
