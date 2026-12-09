// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { Circle, Defs, LinearGradient, Path, Rect, Stop, Svg, Text } from "@vipierozan99/solid-native-svg";

<Svg width={200} height={100} viewBox="0 0 200 100">
  <Defs>
    <LinearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
      <Stop offset={0} stopColor="#38a169" />
      <Stop offset={1} stopColor="#805ad5" />
    </LinearGradient>
  </Defs>
  <Rect width={100} height={100} fill="url(#fade)" />
  <Circle cx={150} cy={50} r={40} stroke="black" strokeWidth={4} fill="none" />
  <Path d="M10 90 L50 10 L90 90" stroke="white" strokeWidth={6} fill="none" />
  <Text x={110} y={95} fontSize={12}>Hello</Text>
</Svg>;

export {};
