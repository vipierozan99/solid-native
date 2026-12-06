// Every test file gets a fake RNGH module (core's ScrollView, Text and Pressable make gestures).
// Tests that play gestures install their own `FakeGestureHandler` over it.
import { FakeGestureHandler } from "@solid-native/gestures/testing";

new FakeGestureHandler().install();
