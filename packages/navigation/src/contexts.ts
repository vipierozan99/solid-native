import { createContext } from "solid-js";

/**
 * Set by a tab for its content: registers a listener for the tab's item being tapped while it's
 * selected. The nearest stack inside pops to its first screen (`TabOptions.popToTopOnReselect`);
 * it hides the context from the stacks inside its own screens.
 */
export const TabReselectContext = createContext<((listener: () => void) => void) | null>(null);
