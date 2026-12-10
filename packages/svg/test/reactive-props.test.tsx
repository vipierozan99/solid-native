import { createSignal } from "solid-js";
import { describe, it } from "vitest";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import { render } from "@vipierozan99/solid-native-testing";
import * as S from "../src/index";
const [n] = createSignal(10);
const [c] = createSignal("red");
const [on] = createSignal(true);
// Every prop from a signal: no element reads one untracked (Solid's dev build would warn, and
// the tests fail on it). As packages/testing/test/reactive-props.test.tsx for core.
const cases: [string, () => JSX.Element][] = [
  ["Svg", () => <S.Svg width={n()} height={n()} viewBox={`0 0 ${n()} ${n()}`} fill={c()} />],
  ["Circle", () => <S.Svg><S.Circle cx={n()} cy={n()} r={n()} fill={c()} stroke={c()} strokeWidth={n()} opacity={on() ? 1 : 0.5} /></S.Svg>],
  ["Rect", () => <S.Svg><S.Rect x={n()} y={n()} width={n()} height={n()} rx={n()} fill={c()} /></S.Svg>],
  ["Path", () => <S.Svg><S.Path d={`M0 0 L${n()} ${n()}`} stroke={c()} strokeDasharray={[n(), n()]} /></S.Svg>],
  ["G", () => <S.Svg><S.G transform={`translate(${n()})`} fill={c()}><S.Line x1={0} y1={0} x2={n()} y2={n()} stroke={c()} /></S.G></S.Svg>],
  ["Text", () => <S.Svg><S.Text x={n()} y={n()} fontSize={n()} fill={c()}>{`v${n()}`}<S.TSpan dx={n()}>t</S.TSpan></S.Text></S.Svg>],
  ["Gradient", () => <S.Svg><S.Defs><S.LinearGradient id="g" x1="0" y1="0" x2={on() ? "1" : "0"} y2="1"><S.Stop offset={on() ? "0" : "1"} stopColor={c()} /></S.LinearGradient></S.Defs><S.Rect width={n()} height={n()} fill="url(#g)" /></S.Svg>],
  ["Polygon", () => <S.Svg><S.Polygon points={`0,0 ${n()},0 0,${n()}`} fill={c()} /><S.Polyline points={[0, 0, n(), n()]} stroke={c()} /></S.Svg>],
  ["Image", () => <S.Svg><S.Image href={{ uri: `https://x/${n()}.png` }} width={n()} height={n()} /></S.Svg>],
  ["Use", () => <S.Svg><S.Defs><S.Circle id="c" r={n()} /></S.Defs><S.Use href="#c" x={n()} /></S.Svg>],
  ["SvgXml", () => <S.SvgXml xml={`<svg viewBox="0 0 ${n()} 10"><rect width="5" height="5"/></svg>`} fill={c()} width={n()} />],
  ["onPress", () => <S.Svg><S.Circle r={n()} onPress={() => {}} disabled={!on()} /></S.Svg>],
];
describe("svg props from signals", () => {
  for (const [name, ui] of cases) it(`${name} reads none of them untracked`, () => void render(ui));
});
