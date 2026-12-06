import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit, type FakeNode } from "@solid-native/renderer/testing";
// The animated package's core, without its native module (as its own tests do).
import { createUIValue } from "../../animated/src/core";
import { installTestUIThread, type TestUIThread } from "@solid-native/animated/testing";
import {
  Circle,
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
  Svg,
  Text,
  TSpan,
  Use,
} from "@solid-native/svg";

const ROOT = 21;
let fabric: FakeFabric;
let ui: TestUIThread;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  ui = installTestUIThread();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

const byName = (name: string): FakeNode[] => fabric.findAll(ROOT, (n) => n.viewName === name);
const one = (name: string): FakeNode => {
  const all = byName(name);
  expect(all).toHaveLength(1);
  return all[0]!;
};
const BLACK = { type: 0, payload: 0xff000000 | 0 };
const RED = { type: 0, payload: 0xffff0000 | 0 };

describe("Svg", () => {
  it("renders the root view, sized by width and height, with its viewBox and a group of inherited props", async () => {
    await mount(() => (
      <Svg testID="drawing" width={120} height="80" viewBox="0 0 24 16" fill="red" strokeWidth={2}>
        <Circle cx={12} cy={8} r={4} />
      </Svg>
    ));
    const root = fabric.findByTestID(ROOT, "drawing");
    expect(root.viewName).toBe("RNSVGSvgViewAndroid");
    expect(root.props).toMatchObject({
      bbWidth: 120,
      bbHeight: "80",
      minX: 0,
      minY: 0,
      vbWidth: 24,
      vbHeight: 16,
      align: "xMidYMid",
      meetOrSlice: 0,
      // Fabric takes style flattened into the props.
      width: 120,
      height: 80,
      flex: 0,
      borderWidth: 0,
    });
    const g = root.children[0]!;
    expect(g.viewName).toBe("RNSVGGroup");
    expect(g.props).toMatchObject({ fill: RED, strokeWidth: 2, propList: ["fill", "strokeWidth"] });
    expect(g.children[0]!.viewName).toBe("RNSVGCircle");
  });

  it("fills its parent when it has no size", async () => {
    await mount(() => <Svg testID="drawing" />);
    expect(fabric.findByTestID(ROOT, "drawing").props).toMatchObject({ bbWidth: "100%", bbHeight: "100%", width: "100%", height: "100%" });
  });
});

describe("shapes", () => {
  it("send their geometry, and fill black by default", async () => {
    await mount(() => (
      <Svg>
        <Rect x={1} y={2} width={10} height={20} rx={3} />
        <Path d="M0 0 L10 10" stroke="#f00" strokeLinecap="round" strokeDasharray="4 2 1" />
        <Polygon points="0,0 10,0 10,10" />
      </Svg>
    ));
    const rect = one("RNSVGRect");
    expect(rect.props).toMatchObject({ x: 1, y: 2, width: 10, height: 20, rx: 3, fill: BLACK });
    // x and y are the rect's position, not a translation.
    expect(rect.props.matrix).toBeUndefined();
    const [path, polygon] = byName("RNSVGPath");
    expect(path!.props).toMatchObject({
      d: "M0 0 L10 10",
      stroke: RED,
      strokeLinecap: 1,
      // An odd dash list repeats, as in SVG.
      strokeDasharray: ["4", "2", "1", "4", "2", "1"],
      propList: ["stroke", "strokeDasharray", "strokeLinecap"],
    });
    expect(polygon!.props.d).toBe("M0 0 10 0 10 10z");
  });

  it("get react-native-svg's defaults: native crashes on a missing length", async () => {
    await mount(() => (
      <Svg>
        <Rect />
        <Circle />
        <Polygon />
      </Svg>
    ));
    expect(one("RNSVGRect").props).toMatchObject({ x: 0, y: 0, width: 0, height: 0 });
    expect(one("RNSVGCircle").props).toMatchObject({ cx: 0, cy: 0, r: 0 });
    expect(one("RNSVGPath").props.d).toBe("Mz");
  });

  it("turns transforms into a matrix", async () => {
    await mount(() => (
      <Svg>
        <G transform="translate(10 20)" x={0}>
          <Circle r={1} scale={2} />
        </G>
      </Svg>
    ));
    const matrix = (node: FakeNode) => (node.props.matrix as number[]).map((v) => v + 0); // -0 → 0
    expect(matrix(byName("RNSVGGroup")[1]!)).toEqual([1, 0, 0, 1, 10, 20]);
    expect(matrix(one("RNSVGCircle"))).toEqual([2, 0, 0, 2, 0, 0]);
  });

  it("refer to clip paths, masks and gradients by id", async () => {
    await mount(() => (
      <Svg>
        <Defs>
          <ClipPath id="clip">
            <Circle r={5} />
          </ClipPath>
        </Defs>
        <Rect clipPath="url(#clip)" fill="url(#fade)" width={10} height={10} />
        <Use href="#clip" x={3} />
      </Svg>
    ));
    expect(one("RNSVGClipPath").props.name).toBe("clip");
    expect(one("RNSVGRect").props).toMatchObject({ clipPath: "clip", fill: { type: 1, brushRef: "fade" } });
    expect(one("RNSVGUse").props).toMatchObject({ href: "clip", x: 3 });
  });

  it("send only the props that changed", async () => {
    const [r, setR] = createSignal(4);
    const [fill, setFill] = createSignal("red");
    await mount(() => (
      <Svg>
        <Circle testID="dot" r={r()} fill={fill()} />
      </Svg>
    ));
    const brush = fabric.findByTestID(ROOT, "dot").props.fill;
    setR(8);
    flush();
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "dot").props).toMatchObject({ r: 8, fill: RED });
    // The fill brush is rebuilt, equal: it isn't sent again (native still has the first one).
    expect(fabric.findByTestID(ROOT, "dot").props.fill).toBe(brush);
    setFill("black");
    flush();
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "dot").props.fill).toEqual(BLACK);
  });
});

describe("gradients", () => {
  it("send their stops as offsets and ARGB colors, sorted, and follow changes to them", async () => {
    const [end, setEnd] = createSignal("#0000ff");
    await mount(() => (
      <Svg>
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="100%" stopColor={end()} stopOpacity={0.5} />
            <Stop offset={0} stopColor="red" />
          </LinearGradient>
        </Defs>
      </Svg>
    ));
    const gradient = one("RNSVGLinearGradient");
    expect(gradient.props).toMatchObject({
      name: "fade",
      x1: "0",
      x2: "1",
      gradientUnits: 0,
      gradient: [0, 0xffff0000 | 0, 1, 0x800000ff | 0],
    });
    expect(gradient.children).toHaveLength(0);
    setEnd("#00ff00");
    flush();
    await nextCommit();
    expect(one("RNSVGLinearGradient").props.gradient).toEqual([0, 0xffff0000 | 0, 1, 0x8000ff00 | 0]);
  });
});

describe("text", () => {
  it("puts strings in spans, with their content", async () => {
    const [name, setName] = createSignal("world");
    await mount(() => (
      <Svg>
        <Text x={4} y={10} fontSize={12} fontWeight="bold" textAnchor="middle">
          Hello <TSpan fill="red">{name()}</TSpan>
        </Text>
      </Svg>
    ));
    const text = one("RNSVGText");
    expect(text.props).toMatchObject({ x: [4], y: [10], font: { fontSize: 12, fontWeight: "bold", textAnchor: "middle" } });
    expect(text.children.map((c) => [c.viewName, c.props.content])).toEqual([
      ["RNSVGTSpan", "Hello "],
      ["RNSVGTSpan", "world"],
    ]);
    setName("there");
    flush();
    await nextCommit();
    expect(one("RNSVGText").children[1]!.props.content).toBe("there");
  });
});

describe("UI values", () => {
  it("go to the UI thread untouched, in numeric props and in the ones extraction reads", async () => {
    const offset = createUIValue(10);
    const radius = createUIValue(3);
    await mount(() => (
      <Svg>
        <Circle testID="ring" r={radius} stroke="black" strokeDasharray="20" strokeDashoffset={offset} opacity={0.5} />
      </Svg>
    ));
    const ring = fabric.findByTestID(ROOT, "ring");
    expect(ring.props).toMatchObject({ opacity: 0.5, propList: ["stroke", "strokeDasharray", "strokeDashoffset"] });
    const sent = ui.applied.flatMap((a) => a.updates.filter((u) => u.tag === ring.tag).map((u) => u.props));
    expect(Object.assign({}, ...sent)).toMatchObject({ r: 3, strokeDashoffset: 10 });
  });
});
