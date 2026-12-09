import { createSignal } from "solid-js";
import { describe, expect, it } from "vitest";
import { Pressable, SectionList, Text, type SectionListHandle } from "@vipierozan99/solid-native-core";
import { act, render, screen, userEvent } from "@vipierozan99/solid-native-testing";

// A SectionList as an app writes and tests it: sections from a signal, a ref variable.
describe("SectionList, as an app uses it", () => {
  it("shows headers and rows, presses a row, scrolls to a far one, and follows new sections", async () => {
    const vegetables = Array.from({ length: 40 }, (_, i) => `Veg ${i}`);
    const [sections, setSections] = createSignal([
      { key: "fruit", title: "Fruit", data: ["Apple", "Banana"] },
      { key: "veg", title: "Vegetables", data: vegetables },
    ]);
    let list!: SectionListHandle;
    const picked: string[] = [];
    render(() => (
      <SectionList testID="list" sections={sections()} estimatedItemHeight={40} ref={list} sectionHeader={(section) => <Text accessibilityRole="header">{section().title}</Text>}>
        {(item) => (
          <Pressable onPress={() => picked.push(item())}>
            <Text>{item()}</Text>
          </Pressable>
        )}
      </SectionList>
    ));
    expect(screen.getAllByRole("header").map((header) => header.text)).toEqual(["Fruit", "Vegetables"]);

    const user = userEvent.setup();
    await user.press(screen.getByText("Banana"));
    expect(picked).toEqual(["Banana"]);

    expect(screen.queryByText("Veg 39")).toBeNull();
    act(() => list.scrollToLocation({ sectionIndex: 1, itemIndex: 39 }));
    await user.scrollTo(screen.getByTestId("list"), { y: 1800 });
    expect(await screen.findByText("Veg 39")).toBeOnTheScreen();

    act(() => setSections([{ key: "fruit", title: "Fruit", data: ["Cherry"] }]));
    expect(await screen.findByText("Cherry")).toBeOnTheScreen();
    expect(screen.queryByText("Vegetables")).toBeNull();
  });
});
