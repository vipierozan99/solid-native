import { createSignal, Show } from "solid-js";
import { ScrollView, Text } from "@vipierozan99/solid-native-core";
import { Button, Row, Section, styles, useScreenTop } from "./App";

/**
 * Things to look at in RN DevTools' Console and Sources tabs (docs/devtools.md): each button
 * logs something, pauses, or makes Solid's dev build warn. Open DevTools first (`j` in the dev
 * server's terminal).
 */
export function ConsoleDemo() {
  const top = useScreenTop();
  const [taps, setTaps] = createSignal(0);
  const [showMistake, setShowMistake] = createSignal(false);
  const [last, setLast] = createSignal("Nothing yet");
  const did = (what: string) => {
    setTaps(taps() + 1);
    setLast(what);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 80 }}>
      <Text style={styles.title}>Console</Text>
      <Text testID="console-last" style={[styles.muted, { marginBottom: 12 }]}>
        Last: {last()} · open DevTools' Console to see it
      </Text>

      <Section title="Logging">
        <Row>
          <Button
            testID="log"
            label="log an object"
            onPress={() => {
              // Objects arrive live: expand them in the Console.
              console.log("Hello from Solid Native", { taps: taps(), at: new Date().toISOString(), nested: { list: [1, 2, 3], flag: true } });
              did("console.log");
            }}
          />
          <Button testID="info" label="info" onPress={() => (console.info("Informational message", taps()), did("console.info"))} />
          <Button testID="warn" label="warn" onPress={() => (console.warn("Something looks off:", { taps: taps() }), did("console.warn"))} />
          <Button
            testID="error"
            label="error"
            onPress={() => {
              // Logged, not thrown: the Console shows the stack, mapped to this file.
              console.error(new Error("Something went wrong (logged, not thrown)"));
              did("console.error");
            }}
          />
        </Row>
      </Section>

      <Section title="Structure and timing">
        <Row>
          <Button
            testID="table"
            label="table"
            onPress={() => {
              console.table([
                { name: "Ada", role: "engineer", commits: 42 },
                { name: "Grace", role: "admiral", commits: 17 },
                { name: "Linus", role: "maintainer", commits: 99 },
              ]);
              did("console.table");
            }}
          />
          <Button
            testID="group"
            label="group"
            onPress={() => {
              console.group("Checkout");
              console.log("validate cart");
              console.group("Payment");
              console.log("authorize card");
              console.groupEnd();
              console.log("send receipt");
              console.groupEnd();
              did("console.group");
            }}
          />
          <Button
            testID="time"
            label="time"
            onPress={() => {
              console.time("busy loop");
              let x = 0;
              for (let i = 0; i < 2_000_000; i++) x += Math.sqrt(i);
              console.timeEnd("busy loop");
              did(`console.time (${Math.round(x)})`);
            }}
          />
          <Button testID="count" label="count" onPress={() => (console.count("count button"), did("console.count"))} />
        </Row>
      </Section>

      <Section title="Debugging">
        <Text style={[styles.muted, { marginBottom: 8 }]}>
          "Pause" stops on a `debugger` statement while DevTools is open (Sources tab; F8 resumes). "Throw" shows the dev overlay. "Solid
          warning" mounts a component that reads a signal outside a tracking scope.
        </Text>
        <Row>
          <Button
            testID="pause"
            label="Pause"
            onPress={() => {
              const local = { taps: taps(), note: "inspect me in Scope" };
              // eslint-disable-next-line no-debugger
              debugger;
              did(`paused with ${JSON.stringify(local)}`);
            }}
          />
          <Button
            testID="throw"
            label="Throw"
            onPress={() => {
              did("threw");
              throw new Error("Thrown from a press handler");
            }}
          />
          <Button testID="solid-warning" label={showMistake() ? "Unmount" : "Solid warning"} onPress={() => (setShowMistake(!showMistake()), did("Solid warning"))} />
        </Row>
        <Show when={showMistake()}>
          <UntrackedRead taps={taps} />
        </Show>
      </Section>
    </ScrollView>
  );
}

/** A deliberate mistake: reads a signal in the component body, which runs once. Solid's dev build warns. */
function UntrackedRead(props: { taps: () => number }) {
  const value = props.taps();
  return <Text style={[styles.muted, { marginTop: 8 }]}>Read {value} once: this won't update. See the Console's warning.</Text>;
}
