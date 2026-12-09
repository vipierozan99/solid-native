import { describe, expectTypeOf, it } from "vitest";
import type { LayoutChangeEvent, ScrollEvent, TextInputProps, TextInputSubmitEditingEvent, ViewProps, ScrollViewProps } from "@vipierozan99/solid-native-core";

// Handlers get RN's payloads, typed: e.nativeEvent.layout.width, not unknown.
describe("event types", () => {
  it("are React Native's payloads", () => {
    expectTypeOf<Parameters<NonNullable<ViewProps["onLayout"]>>[0]>().toEqualTypeOf<LayoutChangeEvent>();
    expectTypeOf<LayoutChangeEvent["nativeEvent"]["layout"]["width"]>().toEqualTypeOf<number>();
    expectTypeOf<Parameters<NonNullable<ScrollViewProps["onScroll"]>>[0]>().toEqualTypeOf<ScrollEvent>();
    expectTypeOf<ScrollEvent["nativeEvent"]["contentOffset"]["y"]>().toEqualTypeOf<number>();
    expectTypeOf<Parameters<NonNullable<TextInputProps["onSubmitEditing"]>>[0]>().toEqualTypeOf<TextInputSubmitEditingEvent>();
    expectTypeOf<TextInputSubmitEditingEvent["nativeEvent"]["text"]>().toEqualTypeOf<string>();
  });
});
