import { createSignal, flush, OBSERVE } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";
// The animated package's core, without its native module (as its own tests do).
import { createUIValue } from "../../animated/src/core";
import { installTestUIThread, type TestUIThread } from "@vipierozan99/solid-native-animated/testing";
import {
  Circle,
  ClipPath,
  Defs,
  FeColorMatrix,
  FeDropShadow,
  FeGaussianBlur,
  FeMerge,
  FeMergeNode,
  Filter,
  ForeignObject,
  G,
  Image,
  LinearGradient,
  Marker,
  parse,
  Pattern,
  SvgUri,
  SvgXml,
  Symbol,
  TextPath,
  Path,
  Polygon,
  Rect,
  Stop,
  Svg,
  Text,
  TSpan,
  Use,
} from "@vipierozan99/solid-native-svg";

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
    allowDiagnostics("SN_NO_OWNER");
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

  const sentTo = (node: FakeNode) =>
    Object.assign({}, ...ui.applied.flatMap((a) => a.updates.filter((u) => u.tag === node.tag).map((u) => u.props)));
  const close = (m: unknown, expected: number[]) =>
    (m as number[]).forEach((n, i) => expect(n).toBeCloseTo(expected[i]!, 6));

  it("convert fill and stroke colors to brushes on the UI thread, and follow their changes", async () => {
    allowDiagnostics("SN_NO_OWNER");
    const color = createUIValue("red");
    await mount(() => (
      <Svg>
        <Circle testID="dot" r={4} fill={color} stroke={color} />
      </Svg>
    ));
    const dot = fabric.findByTestID(ROOT, "dot");
    expect(dot.props.propList).toEqual(expect.arrayContaining(["fill", "stroke"]));
    expect(sentTo(dot)).toMatchObject({ fill: RED, stroke: RED });
    color.set("black");
    await nextCommit();
    ui.frames();
    expect(sentTo(dot)).toMatchObject({ fill: BLACK, stroke: BLACK });
  });

  it("compute the matrix on the UI thread from transform props and RN-style lists, as extraction does", async () => {
    allowDiagnostics("SN_NO_OWNER");
    const x = createUIValue(10);
    const angle = createUIValue(90);
    await mount(() => (
      <Svg>
        <G testID="props" translateX={x} rotation={angle} originX={5} originY={5} />
        <G testID="list" transform={[{ translateX: x }, { rotate: "90deg" }, { scale: 2 }]} />
        <G testID="static" translateX={10} rotation={90} originX={5} originY={5} />
      </Svg>
    ));
    const staticMatrix = fabric.findByTestID(ROOT, "static").props.matrix as number[];
    close(sentTo(fabric.findByTestID(ROOT, "props")).matrix, staticMatrix);
    close(sentTo(fabric.findByTestID(ROOT, "list")).matrix, [0, 2, -2, 0, 10, 0]);
    x.set(20);
    await nextCommit();
    ui.frames();
    close(sentTo(fabric.findByTestID(ROOT, "list")).matrix, [0, 2, -2, 0, 20, 0]);
  });

  it("keep a node's memos while their sources stay the same", async () => {
    allowDiagnostics("SN_NO_OWNER");
    const color = createUIValue("red");
    const [width, setWidth] = createSignal(1);
    await mount(() => (
      <Svg>
        <Circle testID="dot" r={4} fill={color} strokeWidth={width()} />
      </Svg>
    ));
    const before = { ...ui.graph.size };
    setWidth(2);
    flush();
    await nextCommit();
    const dot = fabric.findByTestID(ROOT, "dot");
    expect(dot.props.strokeWidth).toBe(2);
    expect(ui.graph.size).toEqual(before);
  });
});

describe("more elements", () => {
  it("send Symbol, Pattern, Marker, Image, TextPath and ForeignObject's native props, with defaults", async () => {
    await mount(() => (
      <Svg>
        <Defs>
          <Symbol id="icon" viewBox="0 0 10 10">
            <Circle r={5} />
          </Symbol>
          <Pattern id="dots" width={4} height={4} patternUnits="userSpaceOnUse">
            <Circle r={1} />
          </Pattern>
          <Marker id="arrow" orient="auto" refX={2}>
            <Path d="M0 0 L4 2 L0 4z" />
          </Marker>
          <Path id="curve" d="M0 50 Q50 0 100 50" />
        </Defs>
        <Image href="https://example.com/a.png" width={20} height={10} preserveAspectRatio="xMinYMin slice" />
        <Text>
          <TextPath href="#curve" startOffset="10%">
            Along
          </TextPath>
        </Text>
        <ForeignObject x={5}>
          <Rect />
        </ForeignObject>
      </Svg>
    ));
    expect(one("RNSVGSymbol").props).toMatchObject({ name: "icon", vbWidth: 10, vbHeight: 10 });
    expect(one("RNSVGPattern").props).toMatchObject({ name: "dots", x: "0%", width: 4, patternUnits: 1, patternContentUnits: 1 });
    expect(one("RNSVGMarker").props).toMatchObject({ name: "arrow", orient: "auto", refX: 2, refY: 0, markerWidth: 3, markerUnits: "strokeWidth" });
    expect(one("RNSVGImage").props).toMatchObject({ x: 0, width: 20, align: "xMinYMin", meetOrSlice: 1, src: { uri: "https://example.com/a.png" } });
    const textPath = one("RNSVGTextPath");
    expect(textPath.props).toMatchObject({ href: "curve", startOffset: "10%" });
    expect(textPath.children.map((c) => c.props.content)).toEqual(["Along"]);
    expect(one("RNSVGForeignObject").props).toMatchObject({ x: 5, y: "0%", width: "100%" });
  });
});

describe("filters", () => {
  it("send each primitive's props, and FeDropShadow as the primitives it's made of", async () => {
    await mount(() => (
      <Svg>
        <Defs>
          <Filter id="f">
            <FeGaussianBlur in="SourceAlpha" stdDeviation="2 3" result="blur" />
            <FeColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0" />
            <FeMerge>
              <FeMergeNode in="blur" />
              <FeMergeNode in="SourceGraphic" />
            </FeMerge>
          </Filter>
          <Filter id="shadow">
            <FeDropShadow dx={2} dy={4} stdDeviation={3} floodColor="red" floodOpacity={0.5} />
          </Filter>
        </Defs>
        <Rect filter="url(#f)" width={10} height={10} />
      </Svg>
    ));
    const [first, second] = byName("RNSVGFilter");
    expect(first!.props).toMatchObject({ name: "f", x: "-10%", width: "120%", filterUnits: "objectBoundingBox", primitiveUnits: "userSpaceOnUse" });
    expect(first!.children.map((c) => c.viewName)).toEqual(["RNSVGFeGaussianBlur", "RNSVGFeColorMatrix", "RNSVGFeMerge"]);
    expect(first!.children[0]!.props).toMatchObject({ in1: "SourceAlpha", stdDeviationX: 2, stdDeviationY: 3, result: "blur", edgeMode: "none" });
    expect(first!.children[1]!.props.values).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
    expect(first!.children[2]!.props.nodes).toEqual(["blur", "SourceGraphic"]);
    expect(second!.children.map((c) => c.viewName)).toEqual(["RNSVGFeGaussianBlur", "RNSVGFeOffset", "RNSVGFeFlood", "RNSVGFeComposite", "RNSVGFeMerge"]);
    expect(second!.children[2]!.props).toMatchObject({ floodColor: RED, floodOpacity: 0.5 });
    expect(second!.children[3]!.props).toMatchObject({ in1: "", in2: "offsetblur", operator1: "in" });
    expect(second!.children[4]!.props.nodes).toEqual(["", "SourceGraphic"]);
    expect(one("RNSVGRect").props.filter).toBe("f");
  });
});

describe("presses", () => {
  const touch = (node: FakeNode, phase: "Start" | "Move" | "End" | "Cancel", x = 5, y = 5) =>
    fabric.runTask(() => {
      const point = { identifier: 0, pageX: x, pageY: y, locationX: x, locationY: y, target: node.tag, timestamp: 0 };
      fabric.dispatchEvent(node, `topTouch${phase}`, { ...point, touches: phase === "End" || phase === "Cancel" ? [] : [point], changedTouches: [point] });
    });

  it("make a shape respond to touches only while it has a press handler", async () => {
    // A function given to createSignal would make a derived signal: keep it in an object.
    const [handler, setHandler] = createSignal<{ press?: () => void }>({ press: () => {} });
    await mount(() => (
      <Svg>
        <Circle testID="dot" r={4} onPress={handler().press} />
        <Rect testID="plain" />
      </Svg>
    ));
    expect(fabric.findByTestID(ROOT, "dot").props.responsible).toBe(true);
    expect(fabric.findByTestID(ROOT, "plain").props.responsible).toBeUndefined();
    setHandler({});
    flush();
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "dot").props.responsible).toBeUndefined();
  });

  it("press in, press and press out on a tap; a move past the slop cancels", async () => {
    const log: string[] = [];
    await mount(() => (
      <Svg>
        <Path testID="shape" d="M0 0" onPressIn={() => log.push("in")} onPress={() => log.push("press")} onPressOut={() => log.push("out")} />
      </Svg>
    ));
    const shape = fabric.findByTestID(ROOT, "shape");
    touch(shape, "Start");
    touch(shape, "End");
    expect(log).toEqual(["in", "out", "press"]);
    log.length = 0;
    touch(shape, "Start");
    touch(shape, "Move", 30, 5);
    touch(shape, "End", 30, 5);
    expect(log).toEqual(["in", "out"]);
  });

  it("long press after delayLongPress, instead of press", async () => {
    vi.useFakeTimers();
    try {
      const log: string[] = [];
      dispose = render(
        () => (
          <Svg>
            <Rect testID="shape" onPress={() => log.push("press")} onLongPress={() => log.push("long")} delayLongPress={300} />
          </Svg>
        ),
        ROOT,
      );
      await vi.advanceTimersByTimeAsync(0);
      const shape = fabric.findByTestID(ROOT, "shape");
      touch(shape, "Start");
      vi.advanceTimersByTime(300);
      touch(shape, "End");
      expect(log).toEqual(["long"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("markup", () => {
  const ICON = `<?xml version="1.0"?>
<!-- an icon -->
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
  <title>Icon</title>
  <defs>
    <linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="#00f"/></linearGradient>
  </defs>
  <path d="M2 2h20v20H2z" stroke-width="2" stroke="url(#g)" style="opacity: 0.5"/>
  <text x="4" y="12" font-size="8">Hi</text>
</svg>`;

  it("parses elements, attributes (camelCased, numbers as numbers), styles and text", () => {
    const ast = parse(ICON)!;
    expect(ast.tag).toBe("svg");
    expect(ast.props).toMatchObject({ width: 24, viewBox: "0 0 24 24", fill: "none" });
    const path = ast.children.find((c) => typeof c !== "string" && c.tag === "path");
    expect(path).toMatchObject({ props: { d: "M2 2h20v20H2z", strokeWidth: 2, stroke: "url(#g)", style: { opacity: "0.5" } } });
    const text = ast.children.find((c) => typeof c !== "string" && c.tag === "text");
    expect(text).toMatchObject({ children: ["Hi"] });
    expect(() => parse("<svg><g></svg>")).toThrow(/Expected closing tag <\/svg> to match opening tag <g> \(0:/);
  });

  it("SvgXml draws the markup with the components, under the props given", async () => {
    const [xml, setXml] = createSignal<string | null>(ICON);
    await mount(() => <SvgXml testID="icon" xml={xml()} width={48} fallback={<Rect testID="none" />} />);
    const root = fabric.findByTestID(ROOT, "icon");
    expect(root.props).toMatchObject({ bbWidth: 48, bbHeight: 24, vbWidth: 24 });
    expect(one("RNSVGPath").props).toMatchObject({ d: "M2 2h20v20H2z", strokeWidth: 2, stroke: { type: 1, brushRef: "g" }, opacity: 0.5 });
    expect(one("RNSVGLinearGradient").props.gradient).toEqual([0, 0xffff0000 | 0, 1, 0xff0000ff | 0]);
    expect(one("RNSVGTSpan").props.content).toBe("Hi");
    setXml(null);
    flush();
    await nextCommit();
    expect(byName("RNSVGPath")).toHaveLength(0);
    expect(fabric.findByTestID(ROOT, "none").viewName).toBe("RNSVGRect");
  });

  it("SvgXml reports markup that doesn't parse, and draws the fallback", async () => {
    const errors: Error[] = [];
    await mount(() => <SvgXml xml="<svg><path></svg>" onError={(e) => errors.push(e)} fallback={<Rect testID="none" />} />);
    expect(errors[0]?.message).toMatch(/Expected closing tag/);
    expect(fabric.findByTestID(ROOT, "none")).toBeTruthy();
  });

  it("SvgUri fetches the markup and draws it", async () => {
    const fetchMock = vi.fn(async () => new Response(ICON, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const loaded = vi.fn();
      await mount(() => <SvgUri uri="https://example.com/icon.svg" onLoad={loaded} />);
      await nextCommit();
      await nextCommit();
      expect(fetchMock).toHaveBeenCalledWith("https://example.com/icon.svg");
      expect(one("RNSVGPath").props.d).toBe("M2 2h20v20H2z");
      expect(loaded).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reads a shape's ref once, without warning when its props are a spread", async () => {
    const [color] = createSignal("red");
    const capture = OBSERVE!.diagnostics.capture();
    await mount(() => (
      <Svg width={10} height={10} fill={color()}>
        <Circle cx={5} cy={5} r={4} />
      </Svg>
    ));
    expect(capture.stop().filter((e) => e.code === "STRICT_READ_UNTRACKED")).toEqual([]);
  });
});
