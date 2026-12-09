/**
 * Core's hooks for @vipierozan99/solid-native-testing: module state an app keeps for its whole
 * run, put back between tests.
 */
import { resetStatusBar } from "./status-bar";

/** What the app set through core's imperative APIs goes, as in a fresh app. */
export function resetCore(): void {
  resetStatusBar();
}
