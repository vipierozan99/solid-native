// Every test file gets a fake RNGH module (core's ScrollView, Text and Pressable make gestures).
// Tests that play gestures install their own `FakeGestureHandler` over it.
import { resetErrorHalt } from "solid-js";
import { afterEach } from "vitest";
import { FakeGestureHandler } from "@solid-native/gestures/testing";

new FakeGestureHandler().install();

// An error that escapes every boundary halts Solid's reactivity for good. Every surface renders
// inside the gesture root's provider, so a test expecting `render` to throw would halt the
// tests after it.
afterEach(() => resetErrorHalt());
