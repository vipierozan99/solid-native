import { describe, expectTypeOf, it } from "vitest";
import type { LayoutChangeEvent, ListProps, NativeScrollEvent, ScrollEvent, TextInputProps, TextInputSubmitEditingEvent, TextLayoutEvent, TextProps, ViewProps, ScrollViewProps } from "@vipierozan99/solid-native-core";

// Handlers get RN's payloads, typed: e.nativeEvent.layout.width, not unknown.
describe("event types", () => {
  it("are React Native's payloads", () => {
    expectTypeOf<Parameters<NonNullable<ViewProps["onLayout"]>>[0]>().toEqualTypeOf<LayoutChangeEvent>();
    expectTypeOf<LayoutChangeEvent["nativeEvent"]["layout"]["width"]>().toEqualTypeOf<number>();
    expectTypeOf<Parameters<NonNullable<ScrollViewProps["onScroll"]>>[0]>().toEqualTypeOf<ScrollEvent>();
    expectTypeOf<ScrollEvent["nativeEvent"]["contentOffset"]["y"]>().toEqualTypeOf<number>();
    // Not the catch-all `on${string}` handler, whose event is never.
    expectTypeOf<Parameters<NonNullable<ScrollViewProps["onMomentumScrollEnd"]>>[0]>().toEqualTypeOf<ScrollEvent>();
    expectTypeOf<Parameters<NonNullable<ScrollViewProps["onScrollUI"]>>[0]>().toEqualTypeOf<NativeScrollEvent>();
    expectTypeOf<Parameters<NonNullable<ListProps<string>["onScrollUI"]>>[0]>().toEqualTypeOf<NativeScrollEvent>();
    expectTypeOf<Parameters<NonNullable<TextProps["onTextLayout"]>>[0]>().toEqualTypeOf<TextLayoutEvent>();
    expectTypeOf<TextLayoutEvent["nativeEvent"]["lines"][number]["text"]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<NonNullable<TextInputProps["onSubmitEditing"]>>[0]>().toEqualTypeOf<TextInputSubmitEditingEvent>();
    expectTypeOf<TextInputSubmitEditingEvent["nativeEvent"]["text"]>().toEqualTypeOf<string>();
  });
});
