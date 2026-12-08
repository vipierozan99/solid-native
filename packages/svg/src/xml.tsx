import { createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import { createComponent as solidCreateComponent, devWarn, type JSX } from "@vipierozan99/solid-native-renderer";
import {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  ForeignObject,
  G,
  Image,
  Line,
  LinearGradient,
  Marker,
  Mask,
  Path,
  Pattern,
  Polygon,
  Polyline,
  RadialGradient,
  Rect,
  Stop,
  Svg,
  Symbol as SvgSymbol,
  Text,
  TextPath,
  TSpan,
  Use,
} from "./elements";
import { FeBlend, FeColorMatrix, FeComposite, FeDropShadow, FeFlood, FeGaussianBlur, FeMerge, FeMergeNode, FeOffset, Filter } from "./filters";
import type { SvgProps } from "./types";

/**
 * SVG markup as Solid components (docs/svg.md, "Markup"): `SvgXml` draws a string of SVG,
 * `SvgUri` one it fetches. The parser is react-native-svg 15.16's (`xml.tsx`, itself slimmed
 * down from Rich Harris' svg-parser, MIT), ported without its React code; each tag becomes the
 * component of the same name.
 */

/** A parsed element: its tag, its attributes as props (camelCased, numbers as numbers), and its children. */
export interface SvgAstNode {
  tag: string;
  props: Record<string, unknown>;
  children: (SvgAstNode | string)[];
}

type Component = (props: never) => JSX.Element;

/** Solid's `createComponent`, for components whose props are built at run time. */
const createComponent = solidCreateComponent as unknown as (component: unknown, props: object) => JSX.Element;

const warned = new Set<string>();

/** A filter primitive react-native-svg doesn't draw: nothing, with a warning, as it does. */
const unsupported = (tag: string): Component => () => {
  if (!warned.has(tag)) {
    warned.add(tag);
    devWarn("SN_INVALID_SVG_PROP", `The <${tag}> filter isn't supported yet: it's left out.`, { key: `filter=${tag}` });
  }
  return null as unknown as JSX.Element;
};

const TAGS: Record<string, Component> = {
  circle: Circle,
  clipPath: ClipPath,
  defs: Defs,
  ellipse: Ellipse,
  filter: Filter,
  feBlend: FeBlend,
  feColorMatrix: FeColorMatrix,
  feComposite: FeComposite,
  feDropShadow: FeDropShadow,
  feFlood: FeFlood,
  feGaussianBlur: FeGaussianBlur,
  feMerge: FeMerge,
  feMergeNode: FeMergeNode,
  feOffset: FeOffset,
  foreignObject: ForeignObject,
  g: G,
  image: Image,
  line: Line,
  linearGradient: LinearGradient,
  marker: Marker,
  mask: Mask,
  path: Path,
  pattern: Pattern,
  polygon: Polygon,
  polyline: Polyline,
  radialGradient: RadialGradient,
  rect: Rect,
  stop: Stop,
  svg: Svg,
  symbol: SvgSymbol,
  text: Text,
  textPath: TextPath,
  tspan: TSpan,
  use: Use,
};
for (const tag of [
  "feComponentTransfer",
  "feConvolveMatrix",
  "feDiffuseLighting",
  "feDisplacementMap",
  "feDistantLight",
  "feFuncA",
  "feFuncB",
  "feFuncG",
  "feFuncR",
  "feImage",
  "feMorphology",
  "fePointLight",
  "feSpecularLighting",
  "feSpotLight",
  "feTile",
  "feTurbulence",
]) {
  TAGS[tag] = unsupported(tag);
}

/** Draws a parsed element and what's in it. A tag with no component (`<title>`, `<desc>`) draws nothing. */
function draw(node: SvgAstNode | string): JSX.Element {
  if (typeof node === "string") return node as unknown as JSX.Element;
  const tag = TAGS[node.tag];
  if (!tag) return null as unknown as JSX.Element;
  const kids = node.children.map(draw);
  return createComponent(tag, { ...node.props, children: kids });
}

export interface SvgAstProps extends SvgProps {
  ast: SvgAstNode | null;
  /** Props over the root `<svg>`'s own (the other props do the same). */
  override?: SvgProps;
}

/** Draws a parsed drawing: its root `<svg>`'s attributes, under the props given here. */
export function SvgAst(props: SvgAstProps): JSX.Element {
  return (() => {
    const ast = props.ast;
    if (!ast) return null;
    const { ast: _ast, override, children: _children, ...rest } = props;
    return untrack(() => createComponent(Svg, { ...ast.props, ...rest, ...override, children: ast.children.map(draw) }));
  }) as unknown as JSX.Element;
}

export interface SvgXmlProps extends SvgProps {
  /** The SVG markup: `<svg viewBox="0 0 24 24"><path d="…"/></svg>`. */
  xml: string | null;
  /** Called when the markup doesn't parse; the default logs it. Nothing is drawn then. */
  onError?: (error: Error) => void;
  /** Drawn when there's nothing to draw (no markup, or it doesn't parse). */
  fallback?: JSX.Element;
  override?: SvgProps;
}

/** Draws a string of SVG markup. Props given here override the root `<svg>`'s (`width`, `fill`, …). */
export function SvgXml(props: SvgXmlProps): JSX.Element {
  const ast = createMemo(() => {
    if (!props.xml) return null;
    try {
      return parse(props.xml);
    } catch (error) {
      (props.onError ?? console.error)(error as Error);
      return null;
    }
  });
  return (() => {
    const tree = ast();
    if (!tree) return props.fallback ?? null;
    const { xml: _xml, onError: _onError, fallback: _fallback, ...rest } = props;
    return untrack(() => createComponent(SvgAst, { ...rest, ast: tree }));
  }) as unknown as JSX.Element;
}

export interface SvgUriProps extends SvgProps {
  /** Where the SVG is: an `http(s)` or `file` URL, or a `data:image/svg+xml` URI. */
  uri: string | null;
  onError?: (error: Error) => void;
  /** Called once the markup is fetched and drawn. */
  onLoad?: () => void;
  /** Drawn while it loads, and when it fails. */
  fallback?: JSX.Element;
  override?: SvgProps;
}

/** Fetches SVG markup and draws it. */
export function SvgUri(props: SvgUriProps): JSX.Element {
  const [xml, setXml] = createSignal<string | null>(null);
  let disposed = false;
  onCleanup(() => (disposed = true));
  createEffect(
    () => props.uri,
    (uri) => {
      let current = true;
      fetchText(uri)
        .then((text) => {
          if (disposed || !current) return;
          setXml(text);
          if (text) props.onLoad?.();
        })
        .catch((error: Error) => {
          if (disposed || !current) return;
          setXml(null);
          (props.onError ?? console.error)(error);
        });
      return () => (current = false);
    },
  );
  return (() => {
    const { uri: _uri, onLoad: _onLoad, ...rest } = props;
    return untrack(() => createComponent(SvgXml, { ...rest, get xml() { return xml(); } }));
  }) as unknown as JSX.Element;
}

/** The text at `uri`: a data URI decoded, anything else fetched. */
export async function fetchText(uri: string | null | undefined): Promise<string | null> {
  if (!uri) return null;
  if (uri.startsWith("data:image/svg+xml;base64")) return atob(decodeURIComponent(uri).split(";")[1]!.split(",").slice(1).join(","));
  if (uri.startsWith("data:image/svg+xml")) return decodeURIComponent(uri).split(",").slice(1).join(",");
  const response = await fetch(uri);
  if (response.ok || (response.status === 0 && uri.startsWith("file://"))) return await response.text();
  throw new Error(`Fetching ${uri} failed with status ${response.status}`);
}

// --- The parser -----------------------------------------------------------------------------------

const camelCase = (phrase: string) => phrase.replace(/[:-]([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** `"fill: red; stroke-width: 2"` → `{ fill: "red", strokeWidth: "2" }`. */
function parseStyle(text: string): Record<string, string> {
  const style: Record<string, string> = {};
  for (const declaration of text.split(";")) {
    const at = declaration.indexOf(":");
    if (at < 0) continue;
    style[camelCase(declaration.slice(0, at).trim())] = declaration.slice(at + 1).trim();
  }
  return style;
}

function locate(source: string, i: number) {
  const before = source.slice(0, i);
  const line = before.split("\n").length - 1;
  const lineStart = before.lastIndexOf("\n") + 1;
  const lineEnd = source.indexOf("\n", i);
  const text = source.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
  return { line, column: i - lineStart, snippet: `${text}\n${" ".repeat(i - lineStart)}^` };
}

const NAME = /[a-zA-Z0-9:_-]/;
const SPACE = /[\s\t\r\n]/;
const QUOTE = /['"]/;

/**
 * Parses SVG markup into elements (`SvgAstNode`), or throws with the line and column of what
 * doesn't parse. Text in elements is kept (for `<text>`); comments, `<?xml?>` and the doctype
 * are skipped.
 */
export function parse(source: string): SvgAstNode | null {
  const length = source.length;
  let i = 0;
  let current: SvgAstNode | null = null;
  let children: (SvgAstNode | string)[] = [];
  let root: SvgAstNode | null = null;
  const stack: SvgAstNode[] = [];
  type State = (() => State) | null;

  const error = (message: string): never => {
    const { line, column, snippet } = locate(source, i);
    throw new Error(`${message} (${line}:${column})\n\n${snippet}`);
  };

  const allowSpaces = () => {
    while (i < length && SPACE.test(source[i]!)) i += 1;
  };

  const getName = () => {
    let name = "";
    while (i < length && NAME.test(source[i]!)) name += source[i++];
    return name;
  };

  const getAttributeValue = (): string => {
    if (!QUOTE.test(source[i]!)) {
      let value = "";
      while (i < length && !" >/".includes(source[i]!)) value += source[i++];
      return value;
    }
    const quote = source[i++];
    let value = "";
    let escaped = false;
    while (i < length) {
      const char = source[i++]!;
      if (char === quote && !escaped) return value;
      if (char === "\\" && !escaped) escaped = true;
      value += escaped ? `\\${char}` : char;
      escaped = false;
    }
    return value;
  };

  const getAttributes = (props: Record<string, unknown>) => {
    while (i < length) {
      if (!SPACE.test(source[i]!)) return;
      allowSpaces();
      const name = getName();
      if (!name) return;
      let value: string | number | boolean = true;
      allowSpaces();
      if (source[i] === "=") {
        i += 1;
        allowSpaces();
        value = getAttributeValue();
        if (name !== "id" && value.trim() !== "" && !isNaN(+value)) value = +value;
      }
      props[camelCase(name)] = value;
    }
  };

  const metadata = (): State => {
    while (i + 1 < length && (source[i] !== "<" || !(NAME.test(source[i + 1]!) || source.startsWith("<!--", i)))) i++;
    return neutral();
  };

  const neutral = (): State => {
    let text = "";
    while (i < length && source[i] !== "<") text += source[i++];
    if (/\S/.test(text)) children.push(text);
    return source[i] === "<" ? openingTag : neutral;
  };

  const openingTag = (): State => {
    const char = source[i];
    if (char === "?") return neutral; // <?xml ... ?>
    if (char === "!") {
      if (source.startsWith("--", i + 1)) return comment;
      if (source.startsWith("[CDATA[", i + 1)) return cdata;
      if (/doctype/i.test(source.slice(i + 1, i + 8))) return doctype;
    }
    if (char === "/") return closingTag;
    const tag = getName();
    const props: Record<string, unknown> = {};
    const element: SvgAstNode = { tag, props, children: [] };
    if (current) children.push(element);
    else root = element;
    getAttributes(props);
    if (typeof props.style === "string") props.style = parseStyle(props.style);
    let selfClosing = false;
    if (source[i] === "/") {
      i += 1;
      selfClosing = true;
    }
    if (source[i] !== ">") error("Expected >");
    if (!selfClosing) {
      current = element;
      children = element.children;
      stack.push(element);
    }
    return neutral;
  };

  const comment = (): State => {
    const end = source.indexOf("-->", i);
    if (end < 0) error("Expected -->");
    i = end + 2;
    return neutral;
  };

  const cdata = (): State => {
    const end = source.indexOf("]]>", i);
    if (end < 0) error("Expected ]]>");
    children.push(source.slice(i + 7, end));
    i = end + 2;
    return neutral;
  };

  const doctype = (): State => {
    const end = source.indexOf(">", i);
    if (end < 0) error("Expected >");
    i = end;
    return neutral;
  };

  const closingTag = (): State => {
    const tag = getName();
    if (!tag) error("Expected tag name");
    if (current && tag !== current.tag) error(`Expected closing tag </${tag}> to match opening tag <${current.tag}>`);
    allowSpaces();
    if (source[i] !== ">") error("Expected >");
    stack.pop();
    current = stack[stack.length - 1] ?? null;
    if (current) children = current.children;
    return neutral;
  };

  let state: State = metadata;
  while (i < length) {
    if (!state) error("Unexpected character");
    state = state!();
    i += 1;
  }
  if (state !== neutral) error("Unexpected end of input");
  return root;
}
