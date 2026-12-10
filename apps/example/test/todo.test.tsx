import { describe, expect, it } from "vitest";
import { render, screen, userEvent, waitFor } from "@vipierozan99/solid-native-testing";
import { App } from "../src/todo/TodoApp";
import type { Todo, TodoStorage } from "../src/todo/todos";

// The todo app as its user sees it: by text, role and label, through @vipierozan99/solid-native-testing
// (docs/testing.md). The e2e test (e2e/todo.e2e.ts) runs the same flows on a device.

/** A storage the test can look into: what the app saved last. */
function memory(initial: Todo[] = []): TodoStorage & { saved: readonly Todo[] } {
  let saved: readonly Todo[] = initial;
  return {
    load: () => [...initial],
    save: (todos) => void (saved = todos),
    get saved() {
      return saved;
    },
  };
}

const todo = (title: string, done = false): Todo => ({ id: title.toLowerCase(), title, done });

describe("the todo app", () => {
  it("adds what's typed when the keyboard's done key is pressed, and empties the field", async () => {
    const storage = memory();
    render(() => <App storage={storage} />);
    expect(screen.getByTestId("empty")).toBeOnTheScreen();

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("What needs doing?"), "Buy milk", { submitEditing: true });

    expect(screen.getByText("Buy milk")).toBeOnTheScreen();
    expect(storage.saved.map((t) => t.title)).toEqual(["Buy milk"]);
    // The field is cleared with the handle's clear(), which runs on the UI thread: a task later.
    await waitFor(() => expect(screen.getByPlaceholderText("What needs doing?")).toHaveDisplayValue(""));
  });

  // The input's submitBehavior="submit" keeps the keyboard up after Return on device; here each
  // Return adds one todo and the field empties for the next.
  it("adds one todo per Return", async () => {
    const storage = memory();
    render(() => <App storage={storage} />);
    const field = screen.getByPlaceholderText("What needs doing?");
    const user = userEvent.setup();
    await user.type(field, "Milk\n", { skipBlur: true });
    await waitFor(() => expect(screen.getByPlaceholderText("What needs doing?")).toHaveDisplayValue(""));
    await user.type(screen.getByPlaceholderText("What needs doing?"), "Eggs\n", { skipBlur: true });
    expect(storage.saved.map((t) => t.title)).toEqual(["Milk", "Eggs"]);
  });

  it("adds with the Add button too, and not an empty title", async () => {
    render(() => <App storage={memory()} />);
    const user = userEvent.setup();
    await user.press(screen.getByRole("button", { name: "Add todo" }));
    expect(screen.getByTestId("empty")).toBeOnTheScreen();

    await user.type(screen.getByPlaceholderText("What needs doing?"), "Walk the dog");
    await user.press(screen.getByRole("button", { name: "Add todo" }));
    expect(screen.getByText("Walk the dog")).toBeOnTheScreen();
  });

  it("checks one off, filters, and clears the done ones", async () => {
    render(() => <App storage={memory([todo("Milk"), todo("Eggs")])} />);
    const user = userEvent.setup();

    const milk = screen.getByRole("checkbox", { name: "Milk" });
    expect(milk).not.toBeChecked();
    await user.press(milk);
    expect(screen.getByRole("checkbox", { name: "Milk" })).toBeChecked();
    expect(screen.getByTestId("active-count")).toHaveTextContent("1", { exact: false });

    await user.press(screen.getByRole("tab", { name: "Active" }));
    expect(screen.getByRole("tab", { name: "Active" })).toBeSelected();
    expect(screen.queryByText("Milk")).toBeNull();
    expect(screen.getByText("Eggs")).toBeOnTheScreen();

    await user.press(screen.getByRole("tab", { name: "All" }));
    await user.press(screen.getByRole("button", { name: "Clear done" }));
    expect(screen.queryByText("Milk")).toBeNull();
    expect(screen.getByText("Eggs")).toBeOnTheScreen();
  });

  it("deletes a todo by its row's button", async () => {
    const storage = memory([todo("Milk"), todo("Eggs")]);
    render(() => <App storage={storage} />);
    await userEvent.setup().press(screen.getByRole("button", { name: "Delete Milk" }));
    expect(screen.queryByText("Milk")).toBeNull();
    expect(storage.saved.map((t) => t.title)).toEqual(["Eggs"]);
  });
});
