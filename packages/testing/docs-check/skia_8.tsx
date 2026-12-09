// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { Blur, Canvas, Circle, Group, LinearGradient, RoundedRect, vec } from "@vipierozan99/solid-native-skia";

<Canvas style={{ width: 200, height: 100 }}>
  <RoundedRect x={0} y={0} width={120} height={100} r={16}>
    <LinearGradient start={vec(0, 0)} end={vec(120, 0)} colors={["#38a169", "#805ad5"]} />
  </RoundedRect>
  <Group opacity={0.8}>
    <Circle cx={160} cy={50} r={40} color="#3182ce">
      <Blur blur={4} />
    </Circle>
  </Group>
</Canvas>;

export {};
