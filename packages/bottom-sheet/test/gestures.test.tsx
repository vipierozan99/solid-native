import { createSignal } from "solid-js";
import { describe, expect, it } from "vitest";
import { Text } from "@vipierozan99/solid-native-core";
import { BottomSheet } from "@vipierozan99/solid-native-bottom-sheet";
import { fireEvent, getUIThread, render, screen, waitFor } from "@vipierozan99/solid-native-testing";

// As an app tests it: through @vipierozan99/solid-native-testing, the user's gestures.
describe("BottomSheet, as the user moves it", () => {
  function renderSheet(changes: number[]) {
    render(() => (
      <BottomSheet testID="sheet" snapPoints={[200, 600]} enablePanDownToClose backdrop onChange={(index) => changes.push(index)}>
        <Text>Details</Text>
      </BottomSheet>
    ));
    // The sheet sizes its snap points from its container's layout.
    fireEvent.layout(screen.getByTestId("sheet"), { width: 400, height: 800 });
  }

  it("drags up to the next snap point; onChange comes a task later, from the UI thread", async () => {
    const changes: number[] = [];
    renderSheet(changes);
    expect(screen.getByTestId("sheet-sheet").props.transform).toEqual([{ translateY: 600 }]);
    fireEvent.pan(screen.getByText("Details"), { y: -400 });
    await waitFor(() => expect(changes).toEqual([1]));
    // onChange is the snap point it's heading for; the spring settles there.
    getUIThread()!.frames();
    const [{ translateY }] = screen.getByTestId("sheet-sheet").props.transform as [{ translateY: number }];
    expect(translateY).toBeCloseTo(200, 0);
  });

  it("closes from a tap on the backdrop, and from a drag down past the lowest point", async () => {
    const changes: number[] = [];
    renderSheet(changes);
    fireEvent.pan(screen.getByText("Details"), { y: -400 });
    await waitFor(() => expect(changes).toEqual([1]));
    fireEvent.press(screen.getByTestId("sheet-backdrop"));
    await waitFor(() => expect(changes).toEqual([1, -1]));
  });

  it("closes from a drag down, with enablePanDownToClose", async () => {
    const changes: number[] = [];
    renderSheet(changes);
    fireEvent.pan(screen.getByText("Details"), { y: 500 });
    await waitFor(() => expect(changes).toEqual([-1]));
  });
});

describe("BottomSheet with props from signals", () => {
  it("reads none of them untracked (Solid's dev build would warn)", () => {
    const [n] = createSignal(1);
    const [on] = createSignal(true);
    render(() => (
      <BottomSheet snapPoints={[100 * n(), 300]} index={n() - 1} enablePanDownToClose={on()} backdrop={on()}>
        <Text>Details</Text>
      </BottomSheet>
    ));
  });
});
