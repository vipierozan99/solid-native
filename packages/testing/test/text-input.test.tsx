import { describe, expect, it } from "vitest";
import { createSignal, For } from "solid-js";
import { List, ScrollView, Text, TextInput, mask, upperCase, type TextInputHandle } from "@vipierozan99/solid-native-core";
import { allowDiagnostics, fireEvent, formatTree, render, screen, userEvent, waitFor } from "@vipierozan99/solid-native-testing";

describe("a TextInput's text in tests", () => {
  it("is what it started with, then what's typed", () => {
    render(() => <TextInput testID="name" defaultValue="Ada" />);
    expect(screen.getByTestId("name").text).toBe("Ada");
    fireEvent.changeText(screen.getByTestId("name"), "Ada L");
    expect(screen.getByTestId("name").text).toBe("Ada L");
    // As RN Testing Library's: a text query finds texts, the display value finds an input's.
    expect(screen.queryByText("Ada L")).toBeNull();
    expect(screen.getByDisplayValue("Ada L").type).toBe("AndroidTextInput");
  });

  it("is what a controller made of the keystroke", () => {
    render(() => (
      <>
        <TextInput testID="code" onChangeUI={upperCase} />
        <TextInput testID="phone" onChangeUI={mask("(999) 999-9999")} />
      </>
    ));
    fireEvent.changeText(screen.getByTestId("code"), "abc");
    expect(screen.getByTestId("code").text).toBe("ABC");
    fireEvent.changeText(screen.getByTestId("phone"), "5551234");
    expect(screen.getByTestId("phone").text).toBe("(555) 123-4");
  });

  it("is what JS set, before and after the input reached native", async () => {
    let input!: TextInputHandle;
    render(() => <TextInput testID="t" ref={(handle) => (input = handle)} />);
    await input.setText("from JS");
    expect(screen.getByTestId("t").text).toBe("from JS");
    fireEvent.changeText(screen.getByTestId("t"), "from JS!");
    await input.clear();
    expect(screen.getByTestId("t").text).toBe("");
  });
});

describe("mistakes from React Native habits", () => {
  it("warns that TextInput has no value prop", () => {
    allowDiagnostics("SN_TEXT_INPUT_VALUE");
    const warn = console.warn;
    const out: string[] = [];
    console.warn = (...args: unknown[]) => void out.push(args.join(" "));
    try {
      render(() => <TextInput {...({ value: "fixed" } as object)} />);
    } finally {
      console.warn = warn;
    }
    expect(out.join("\n")).toContain("[SN_TEXT_INPUT_VALUE] TextInput has no `value` prop");
  });

  it("says List takes each and a child function, not FlatList's data and renderItem", () => {
    allowDiagnostics();
    const error = console.error;
    console.error = () => {};
    try {
      expect(() => render(() => <List {...({ data: [1], renderItem: () => <Text>x</Text> } as unknown as Parameters<typeof List>[0])} />)).toThrow(
        "List: `each`, not `data`, takes the items; the row is the child function, not `renderItem`.",
      );
    } finally {
      console.error = error;
    }
  });

  it("warns that a ScrollView's alignItems goes in contentContainerStyle", () => {
    allowDiagnostics("SN_SCROLL_VIEW_CHILD_LAYOUT");
    const warn = console.warn;
    const out: string[] = [];
    console.warn = (...args: unknown[]) => void out.push(args.join(" "));
    try {
      render(() => (
        <ScrollView style={{ alignItems: "center" }}>
          <Text>x</Text>
        </ScrollView>
      ));
    } finally {
      console.warn = warn;
    }
    expect(out.join("\n")).toContain("ScrollView's style has alignItems, which lays out its content view, not your children: put it in contentContainerStyle.");
  });

  it("types key by key: each key goes through the controller, as on a keyboard", () => {
    const keys: string[] = [];
    const changes: string[] = [];
    let blurred = false;
    render(() => (
      <TextInput
        testID="phone"
        onChangeUI={mask("(999) 999-9999")}
        onKeyPress={(e) => keys.push(e.nativeEvent.key)}
        onChangeText={(t) => changes.push(t)}
        onBlur={() => (blurred = true)}
      />
    ));
    const phone = screen.getByTestId("phone");
    fireEvent.type(phone, "5551234\b5");
    expect(phone.text).toBe("(555) 123-5");
    expect(keys).toEqual(["5", "5", "5", "1", "2", "3", "4", "Backspace", "5"]);
    expect(changes.at(-1)).toBe("(555) 123-5");
    expect(blurred).toBe(true);
    fireEvent.clear(phone);
    expect(phone.text).toBe("");
  });

  it("types Enter as submit in a single-line input", () => {
    const submitted: string[] = [];
    render(() => <TextInput testID="q" onSubmitEditing={(e) => submitted.push(e.nativeEvent.text)} />);
    fireEvent.type(screen.getByTestId("q"), "cats\n", { skipBlur: true });
    expect(submitted).toEqual(["cats"]);
    expect(screen.getByTestId("q").text).toBe("cats");
  });

  it("takes no typing in a read-only input, as on device", () => {
    const changes: string[] = [];
    render(() => <TextInput testID="ro" editable={false} defaultValue="fixed" onChangeText={(t) => changes.push(t)} />);
    fireEvent.changeText(screen.getByTestId("ro"), "x");
    fireEvent.type(screen.getByTestId("ro"), "y");
    expect(changes).toEqual([]);
    expect(screen.getByTestId("ro")).toHaveDisplayValue("fixed");
  });

  it("shows what's in the field as value in the printed tree", () => {
    render(() => <TextInput testID="name" placeholder="Name" />);
    fireEvent.type(screen.getByTestId("name"), "Ada");
    const printed = formatTree([screen.toJSON()!].flat());
    expect(printed).toContain('value="Ada"');
    expect(printed).not.toContain("mostRecentEventCount");
  });

  it("keeps to maxLength as Android's filter does: what fits, and no change past it", async () => {
    const changes: string[] = [];
    render(() => <TextInput testID="pin" maxLength={4} onChangeText={(text) => changes.push(text)} />);
    fireEvent.type(screen.getByTestId("pin"), "12345");
    expect(changes).toEqual(["1", "12", "123", "1234"]);
    fireEvent.clear(screen.getByTestId("pin"));
    await userEvent.setup().paste(screen.getByTestId("pin"), "987654");
    expect(screen.getByTestId("pin")).toHaveDisplayValue("9876");
  });

  it("takes the return key as native does, by submitBehavior", () => {
    const log: string[] = [];
    const Field = (props: { id: string; submitBehavior?: "submit" | "blurAndSubmit" | "newline"; multiline?: boolean }) => (
      <TextInput
        testID={props.id}
        multiline={props.multiline}
        submitBehavior={props.submitBehavior}
        onSubmitEditing={() => log.push(`${props.id} submit`)}
        onBlur={() => log.push(`${props.id} blur`)}
      />
    );
    render(() => (
      <>
        <Field id="single" />
        <Field id="next" submitBehavior="submit" />
        <Field id="notes" multiline />
      </>
    ));
    // Single-line: submits, then focus leaves (the rest of the keys go nowhere).
    fireEvent.type(screen.getByTestId("single"), "a\nb", { skipBlur: true });
    expect(screen.getByTestId("single")).toHaveDisplayValue("a");
    // "submit": submits and keeps focus, as a form moving to the next field wants.
    fireEvent.type(screen.getByTestId("next"), "a\nb", { skipBlur: true });
    expect(screen.getByTestId("next")).toHaveDisplayValue("ab");
    // Multiline: a new line.
    fireEvent.type(screen.getByTestId("notes"), "a\nb", { skipBlur: true });
    expect(screen.getByTestId("notes")).toHaveDisplayValue("a\nb");
    expect(log).toEqual(["single submit", "single blur", "next submit"]);
  });

  it("takes a press as a tap on the field: it gets focus, once", () => {
    const log: string[] = [];
    render(() => (
      <>
        <TextInput testID="name" onFocus={() => log.push("name")} />
        <TextInput testID="fixed" editable={false} onFocus={() => log.push("fixed")} />
      </>
    ));
    fireEvent.press(screen.getByTestId("name"));
    fireEvent.press(screen.getByTestId("name"));
    fireEvent.press(screen.getByTestId("fixed"));
    expect(log).toEqual(["name"]);
  });
});

describe("type's submitEditing", () => {
  it("submits what was typed, then blurs, as RN Testing Library's", async () => {
    const log: string[] = [];
    render(() => (
      <TextInput
        placeholder="Todo"
        onSubmitEditing={(e) => log.push(`submit ${e.nativeEvent.text}`)}
        onBlur={() => log.push("blur")}
      />
    ));
    await userEvent.setup().type(screen.getByPlaceholderText("Todo"), "Milk", { submitEditing: true });
    expect(log).toEqual(["submit Milk", "blur"]);
  });
});

describe("a todo input cleared on submit", () => {
  it("adds the item, and the input is empty once setText has run on the UI thread", async () => {
    const [items, setItems] = createSignal<string[]>([]);
    let input!: TextInputHandle;
    render(() => (
      <>
        <TextInput
          ref={input}
          placeholder="Todo"
          submitBehavior="submit"
          onSubmitEditing={(e) => {
            setItems([...items(), e.nativeEvent.text]);
            void input.setText("");
          }}
        />
        <For each={items()}>{(item) => <Text>{item}</Text>}</For>
      </>
    ));
    await userEvent.setup().type(screen.getByPlaceholderText("Todo"), "Milk\n");
    expect(screen.getByText("Milk")).toBeOnTheScreen();
    await waitFor(() => expect(screen.getByPlaceholderText("Todo")).toHaveDisplayValue(""));
  });
});
