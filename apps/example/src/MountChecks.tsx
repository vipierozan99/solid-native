import { createSignal } from "solid-js";
import { Text, View } from "@vipierozan99/solid-native-core";
import { Button, Row, Section, styles, useScreenTop } from "./App";

/**
 * On-device check for docs/architecture.md §9.2: a task's Solid updates should reach native as
 * one commit and one mount. Launch with `--es screen mounts` and commit logging on (see
 * docs/running.md, "One commit per task"); each button is one case.
 */
export function MountChecks() {
  const top = useScreenTop();
  const [a, setA] = createSignal(0);
  const [b, setB] = createSignal(0);
  return (
    <View style={[styles.screen, { paddingTop: top }]}>
      <Text style={styles.title}>Mount checks</Text>
      <Section title="Values">
        <Text testID="a" style={styles.big}>
          A: {a()}
        </Text>
        <Text testID="b" style={styles.big}>
          B: {b()}
        </Text>
      </Section>
      <Section title="One task each (expect one commit)">
        <Row>
          <Button testID="single" label="A" onPress={() => setA(a() + 1)} />
          <Button
            testID="both"
            label="A + B"
            onPress={() => {
              setA(a() + 1);
              setB(b() + 1);
            }}
          />
          <Button
            testID="microtask"
            label="A, then B in a microtask"
            onPress={() => {
              setA(a() + 1);
              Promise.resolve().then(() => setB(b() + 1));
            }}
          />
        </Row>
      </Section>
      <Section title="Two tasks (expect two commits)">
        <Row>
          <Button
            testID="timeout"
            label="A, then B after setTimeout 0"
            onPress={() => {
              setA(a() + 1);
              setTimeout(() => setB(b() + 1), 0);
            }}
          />
        </Row>
      </Section>
    </View>
  );
}
