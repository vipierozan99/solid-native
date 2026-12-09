import { createSignal, Show } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { Pressable, Text, TextInput, View } from "@vipierozan99/solid-native-core";
import { act, fireEvent, render, screen, within } from "@vipierozan99/solid-native-testing";

function Form() {
  return (
    <View>
      <TextInput testID="name" placeholder="Name" defaultValue="Ada" accessibilityLabel="Your name" />
      <TextInput testID="city" placeholder="City" accessibilityHint="Where you live" />
      <Pressable accessibilityRole="button" accessibilityLabel="Save" onPress={() => {}}>
        <Text>Save</Text>
      </Pressable>
    </View>
  );
}

describe("queries", () => {
  it("has RN Testing Library's six of each kind", async () => {
    render(() => <Form />);
    for (const kind of ["TestId", "Text", "PlaceholderText", "DisplayValue", "LabelText", "HintText", "Role"]) {
      for (const variant of ["getBy", "getAllBy", "queryBy", "queryAllBy", "findBy", "findAllBy"]) {
        expect(screen, `${variant}${kind}`).toHaveProperty(`${variant}${kind}`);
      }
    }
    expect(screen.getAllByPlaceholderText(/^(Name|City)$/)).toHaveLength(2);
    expect(screen.queryAllByLabelText("Nope")).toEqual([]);
    expect(await screen.findAllByRole("button")).toHaveLength(1);
  });

  it("finds an input by the text in it, typed or written by the app", () => {
    render(() => <Form />);
    expect(screen.getByDisplayValue("Ada").props.testID).toBe("name");
    fireEvent.changeText(screen.getByPlaceholderText("City"), "Lyon");
    expect(screen.getByDisplayValue("Lyon").props.testID).toBe("city");
    expect(screen.queryByDisplayValue("Paris")).toBeNull();
  });

  it("finds a view by its hint", () => {
    render(() => <Form />);
    expect(screen.getByHintText("Where you live").props.testID).toBe("city");
  });

  it("findAllBy waits for them", async () => {
    const [items, setItems] = createSignal<string[]>([]);
    render(() => (
      <View>
        {items().map((item) => (
          <Text>{item}</Text>
        ))}
      </View>
    ));
    setTimeout(() => act(() => setItems(["a", "b"])), 10);
    expect((await screen.findAllByText(/^[ab]$/)).map((t) => t.text)).toEqual(["a", "b"]);
  });

  it("within: the queries over one view and what's inside it", () => {
    render(() => (
      <View>
        {["Milk", "Eggs"].map((item) => (
          <View testID={`row-${item}`}>
            <Text>{item}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Delete" onPress={() => {}} />
          </View>
        ))}
      </View>
    ));
    expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(2);
    const row = within(screen.getByTestId("row-Eggs"));
    expect(row.getByText("Eggs")).toBeOnTheScreen();
    expect(row.queryByText("Milk")).toBeNull();
    expect(row.getByRole("button", { name: "Delete" })).toBeOnTheScreen();
  });
});

describe("a role query that finds nothing", () => {
  it("says when the name's text is there, without the role", () => {
    render(() => (
      <Pressable onPress={() => {}}>
        <Text>Save</Text>
      </Pressable>
    ));
    expect(() => screen.getByRole("button", { name: "Save" })).toThrow('give its Pressable role="button"');
  });
});

describe("text matching, as RN Testing Library's", () => {
  it("trims and collapses whitespace; exact: false matches a substring in any case; a normalizer replaces that", () => {
    render(() => <Text>{"  Hello   World  "}</Text>);
    expect(screen.getByText("Hello World")).toBeOnTheScreen();
    expect(screen.getByText("hello", { exact: false })).toBeOnTheScreen();
    expect(screen.queryByText("hello")).toBeNull();
    expect(screen.getByText("  Hello   World  ", { normalizer: (text) => text })).toBeOnTheScreen();
  });
});

describe("findBy's wait options", () => {
  it("takes them in a third argument too, as RN Testing Library's", async () => {
    vi.useFakeTimers();
    try {
      const [loaded, setLoaded] = createSignal(false);
      setTimeout(() => setLoaded(true), 3000);
      render(() => (
        <View>
          <Show when={loaded()}>
            <Text>Loaded</Text>
          </Show>
        </View>
      ));
      expect(await screen.findByText("Loaded", {}, { timeout: 5000 })).toBeOnTheScreen();
    } finally {
      vi.useRealTimers();
    }
  });
});
