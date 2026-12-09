import { describe, expect, it } from "vitest";
import { Pressable, Text, View } from "@vipierozan99/solid-native-core";
import { createUIValue, withTiming } from "@vipierozan99/solid-native-animated";
import { fireEvent, getUIThread, render, screen } from "@vipierozan99/solid-native-testing";

function Fade() {
  const opacity = createUIValue(0);
  return (
    <Pressable testID="show" onPress={() => opacity.set(withTiming(1, { duration: 300 }))}>
      <View testID="box" style={{ opacity }} />
      <Text>Show</Text>
    </Pressable>
  );
}

describe("testing an animation", () => {
  it("shows what the UI thread set in the element's props, frame by frame", () => {
    render(() => <Fade />);
    const box = screen.getByTestId("box");
    expect(box).toHaveStyle({ opacity: 0 });
    fireEvent.press(screen.getByTestId("show"));

    getUIThread()!.advance(150);
    const half = box.props.opacity as number;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);

    getUIThread()!.frames(); // to the end
    expect(box).toHaveStyle({ opacity: 1 });
  });
});
