/**
 * Style props Yoga lays out with. A UI value in one of these is committed to the shadow tree
 * from the UI thread (a commit and a layout per frame); any other prop is written straight to
 * the view (architecture §6).
 */
export const LAYOUT_PROPS = new Set([
  "alignContent", "alignItems", "alignSelf", "aspectRatio", "borderBottomWidth", "borderEndWidth",
  "borderLeftWidth", "borderRightWidth", "borderStartWidth", "borderTopWidth", "borderWidth",
  "bottom", "boxSizing", "columnGap", "direction", "display", "end", "flex", "flexBasis",
  "flexDirection", "flexGrow", "flexShrink", "flexWrap", "gap", "height", "inset", "insetBlock",
  "insetBlockEnd", "insetBlockStart", "insetInline", "insetInlineEnd", "insetInlineStart",
  "justifyContent", "left", "margin", "marginBlock", "marginBlockEnd", "marginBlockStart",
  "marginBottom", "marginEnd", "marginHorizontal", "marginInline", "marginInlineEnd",
  "marginInlineStart", "marginLeft", "marginRight", "marginStart", "marginTop", "marginVertical",
  "maxHeight", "maxWidth", "minHeight", "minWidth", "overflow", "padding", "paddingBlock",
  "paddingBlockEnd", "paddingBlockStart", "paddingBottom", "paddingEnd", "paddingHorizontal",
  "paddingInline", "paddingInlineEnd", "paddingInlineStart", "paddingLeft", "paddingRight",
  "paddingStart", "paddingTop", "paddingVertical", "position", "right", "rowGap", "start", "top",
  "width",
]);
