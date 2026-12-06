/**
 * Accessibility props every component takes: RN's, and the web-style aliases (`aria-*`, `role`,
 * `id`, `tabIndex`), which the renderer maps to them as RN does (renderer's aria.ts). An alias
 * wins over the prop it stands for.
 */

export type Role =
  | "alert" | "alertdialog" | "application" | "article" | "banner" | "button" | "cell" | "checkbox"
  | "columnheader" | "combobox" | "complementary" | "contentinfo" | "definition" | "dialog"
  | "directory" | "document" | "feed" | "figure" | "form" | "grid" | "group" | "heading" | "img"
  | "link" | "list" | "listitem" | "log" | "main" | "marquee" | "math" | "menu" | "menubar"
  | "menuitem" | "meter" | "navigation" | "none" | "note" | "option" | "presentation"
  | "progressbar" | "radio" | "radiogroup" | "region" | "row" | "rowgroup" | "rowheader"
  | "scrollbar" | "searchbox" | "separator" | "slider" | "spinbutton" | "status" | "summary"
  | "switch" | "tab" | "table" | "tablist" | "tabpanel" | "term" | "timer" | "toolbar" | "tooltip"
  | "tree" | "treegrid" | "treeitem";

export interface AccessibilityState {
  disabled?: boolean;
  selected?: boolean;
  checked?: boolean | "mixed";
  busy?: boolean;
  expanded?: boolean;
}

export interface AccessibilityValue {
  min?: number;
  max?: number;
  now?: number;
  text?: string;
}

export interface AccessibilityProps {
  accessible?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: string;
  accessibilityState?: AccessibilityState;
  accessibilityValue?: AccessibilityValue;
  accessibilityLiveRegion?: "none" | "polite" | "assertive";
  accessibilityLabelledBy?: string | string[];
  accessibilityElementsHidden?: boolean;
  importantForAccessibility?: "auto" | "yes" | "no" | "no-hide-descendants";
  accessibilityActions?: readonly { name: string; label?: string }[];
  onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
  nativeID?: string;
  role?: Role;
  /** `nativeID`. */
  id?: string;
  /** `focusable`: 0 is focusable, -1 isn't. */
  tabIndex?: 0 | -1;
  "aria-label"?: string;
  /** Ids (`nativeID`) of the views that label it, comma-separated. */
  "aria-labelledby"?: string;
  /** `accessibilityLiveRegion`; `off` is `none`. */
  "aria-live"?: "polite" | "assertive" | "off";
  /** Hides it and its descendants from screen readers. */
  "aria-hidden"?: boolean;
  "aria-busy"?: boolean;
  "aria-checked"?: boolean | "mixed";
  "aria-disabled"?: boolean;
  "aria-expanded"?: boolean;
  "aria-selected"?: boolean;
  "aria-valuemax"?: number;
  "aria-valuemin"?: number;
  "aria-valuenow"?: number;
  "aria-valuetext"?: string;
}
