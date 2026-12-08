import resolveAssetSource from "react-native/Libraries/Image/resolveAssetSource";
import { getOwner, type Owner } from "solid-js";
import { createElement, devWarn, registerViewProps, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { forward } from "./forward";
import { applyProps, type Style, type ViewProps } from "./index";
import type { ImageStyle, StyleProp, TextStyle } from "./style";

/** A remote or local image: `{ uri }`, with its size and request headers if known. */
export interface ImageURISource {
  uri: string;
  width?: number;
  height?: number;
  scale?: number;
  headers?: Record<string, string>;
  cache?: "default" | "reload" | "force-cache" | "only-if-cached";
}

/** `require("./icon.png")` (an asset id), a `{ uri }`, or several sizes to pick from. */
export type ImageSource = number | ImageURISource | readonly ImageURISource[];

export type ResizeMode = "cover" | "contain" | "stretch" | "repeat" | "center" | "none";

export interface ImageProps extends ViewProps {
  style?: StyleProp<ImageStyle>;
  source?: ImageSource;
  /** Shorthand for `source={{ uri: src }}`. */
  src?: string;
  /** Shown while `source` loads (a local asset). */
  defaultSource?: number | ImageURISource;
  /** How the image fills the view. Default `cover`. Also accepted in `style`. */
  resizeMode?: ResizeMode;
  /** Android: how the image is decoded to the view's size. */
  resizeMethod?: "auto" | "resize" | "scale" | "none";
  /** Blur in dp. */
  blurRadius?: number;
  /** Colors every non-transparent pixel (icons). Also accepted in `style`. */
  tintColor?: string;
  /** Android: fade-in on load, in ms. Default 300. */
  fadeDuration?: number;
  /** Android: show progressive JPEGs as they arrive. */
  progressiveRenderingEnabled?: boolean;
  alt?: string;
  onLoadStart?: () => void;
  onProgress?: (event: NativeSyntheticEvent<{ loaded: number; total: number }>) => void;
  onLoad?: (event: NativeSyntheticEvent<{ source: { uri: string; width: number; height: number } }>) => void;
  onError?: (event: NativeSyntheticEvent<{ error: string }>) => void;
  onLoadEnd?: () => void;
}

registerViewProps("RCTImageView", { colors: ["tintColor", "overlayColor"] });

const EMPTY: ImageURISource[] = [{ uri: "" }];

declare const __DEV__: boolean | undefined;
const dev = typeof __DEV__ !== "undefined" && __DEV__;

/**
 * RN's `Image` (`RCTImageView`: Fresco on Android, RCTImageView on iOS). `source` takes what
 * RN's does: an asset from `require`, a `{ uri }` (with `headers`), or several sizes. A single
 * source's `width` and `height` size the view unless `style` does. Load events fire only when
 * a handler is set, as in RN. No children: `ImageBackground` puts content over an image. RN's
 * statics are on it: `Image.getSize`, `prefetch`, `queryCache`, … (Android).
 */
export const Image = ImageComponent as typeof ImageComponent & ImageStatics;

function ImageComponent(props: ImageProps): JSX.Element {
  const node = createElement("RCTImageView");
  // Layout events have no owner: a warning about this image points here.
  const owner = getOwner();
  const sources = (): ImageURISource[] => {
    if (props.src != null) return [{ uri: props.src }];
    const source = props.source;
    if (source == null) return EMPTY;
    if (Array.isArray(source)) return source as ImageURISource[];
    const resolved = resolveAssetSource(source as number | ImageURISource);
    return resolved ? [resolved] : EMPTY;
  };
  applyProps(
    node,
    forward(props, OWN, {
      get source() {
        return sources();
      },
      get headers() {
        return sources()[0]?.headers;
      },
      get defaultSource() {
        return props.defaultSource != null ? resolveAssetSource(props.defaultSource)?.uri : undefined;
      },
      get style(): Style {
        const list = sources();
        const size = list.length === 1 ? { width: list[0]!.width, height: list[0]!.height } : null;
        return [size, BASE, props.style];
      },
      get resizeMode() {
        return props.resizeMode ?? styleValue(props.style, "resizeMode") ?? "cover";
      },
      get tintColor() {
        return props.tintColor ?? styleValue(props.style, "tintColor");
      },
      get accessible() {
        return props.alt != null ? true : props.accessible;
      },
      get accessibilityLabel() {
        return props.accessibilityLabel ?? props.alt;
      },
      // Dev: checks the laid-out size (see checkSize).
      get onLayout() {
        if (!dev) return props.onLayout;
        const own = props.onLayout;
        return (event: NativeSyntheticEvent) => {
          checkSize(event, sources(), props.style, owner);
          (own as ((event: NativeSyntheticEvent) => void) | undefined)?.(event);
        };
      },
      get shouldNotifyLoadEvents() {
        return !!(props.onLoadStart || props.onLoad || props.onLoadEnd || props.onError || props.onProgress);
      },
    }) as ViewProps,
  );
  return node;
}

const OWN = new Set(["source", "src", "defaultSource", "style", "resizeMode", "tintColor", "alt", "children", "onLayout"]);

/**
 * Dev: an image from a URI has no size of its own (RN doesn't size a view by a file it hasn't
 * loaded): with no width and height it's laid out at 0, and never shows.
 */
function checkSize(event: NativeSyntheticEvent, sources: ImageURISource[], style: Style, owner: Owner | null): void {
  const { width, height } = (event.nativeEvent as unknown as { layout: { width: number; height: number } }).layout;
  if (width > 0 && height > 0) return;
  const source = sources[0];
  if (!source?.uri || source.width || source.height || styleValue(style, "display") === "none") return;
  const uri = source.uri.length > 60 ? `${source.uri.slice(0, 57)}...` : source.uri;
  devWarn(
    "SN_IMAGE_NO_SIZE",
    `An Image from "${uri}" is laid out at ${Math.round(width)}×${Math.round(height)}: it doesn't show. An image from a URI has no size of its own: ` +
      "give it a width and a height (or a width and an aspectRatio) in its style, or in its source.",
    { key: source.uri, subject: owner },
  );
}
const BASE = { overflow: "hidden" } as const;

/** A key from a style that may be an array of styles: the last one set wins. */
function styleValue(style: Style, key: string): unknown {
  if (!style) return undefined;
  if (Array.isArray(style)) {
    for (let i = style.length - 1; i >= 0; i--) {
      const value = styleValue(style[i] as Style, key);
      if (value !== undefined) return value;
    }
    return undefined;
  }
  return (style as Record<string, unknown>)[key];
}

/** RN's image loader module on Android (`ImageLoader`), as `Image`'s functions use it. */
interface ImageLoader {
  getSize(uri: string): Promise<{ width: number; height: number }>;
  getSizeWithHeaders(uri: string, headers: Record<string, string>): Promise<{ width: number; height: number }>;
  prefetchImage(uri: string, requestId: number): Promise<boolean>;
  abortRequest(requestId: number): void;
  queryCache(uris: string[]): Promise<Record<string, "memory" | "disk" | "disk/memory">>;
}

declare const require: (id: string) => { default: unknown };
let imageLoader: ImageLoader | undefined;

// Loaded on first use, as RN's modules are (apis.ts). iOS has a different module
// (NativeImageLoaderIOS, `getSize` resolving to [width, height]): not built (docs/parity.md, `Image`).
function loader(): ImageLoader {
  return (imageLoader ??= require("react-native/Libraries/Image/NativeImageLoaderAndroid").default as ImageLoader);
}

/** @internal Tests: a fake image loader module. */
export function setImageLoader(next: ImageLoader | undefined): void {
  imageLoader = next;
}

/** What `Image.getSize` calls with the image's size, in pixels. */
export type SizeCallback = (width: number, height: number) => void;

function sized(uri: string, promise: Promise<{ width: number; height: number }>, success?: SizeCallback, failure?: (error: unknown) => void): Promise<{ width: number; height: number }> | void {
  if (typeof success !== "function") return promise;
  promise.then(({ width, height }) => success(width, height)).catch(failure ?? (() => console.warn(`Failed to get size for image: ${uri}`)));
}

let nextRequestId = 1;

/**
 * An image's size in pixels before showing it: a promise, or RN's older callback form. Fetches
 * the image (into the cache) if it isn't cached.
 */
function getSize(uri: string): Promise<{ width: number; height: number }>;
function getSize(uri: string, success: SizeCallback, failure?: (error: unknown) => void): void;
function getSize(uri: string, success?: SizeCallback, failure?: (error: unknown) => void) {
  return sized(uri, loader().getSize(uri), success, failure);
}

/** `getSize`, with headers for the request. */
function getSizeWithHeaders(uri: string, headers: Record<string, string>): Promise<{ width: number; height: number }>;
function getSizeWithHeaders(uri: string, headers: Record<string, string>, success: SizeCallback, failure?: (error: unknown) => void): void;
function getSizeWithHeaders(uri: string, headers: Record<string, string>, success?: SizeCallback, failure?: (error: unknown) => void) {
  return sized(uri, loader().getSizeWithHeaders(uri, headers), success, failure);
}

/**
 * Downloads an image into the cache, so an `Image` with it shows at once. `callback` gets the
 * request's id at once, for `abortPrefetch`. Resolves to whether it was fetched.
 */
function prefetch(uri: string, callback?: (requestId: number) => void): Promise<boolean> {
  const requestId = nextRequestId++;
  callback?.(requestId);
  return loader().prefetchImage(uri, requestId);
}

/** Cancels a `prefetch` by the id its callback got. */
function abortPrefetch(requestId: number): void {
  loader().abortRequest(requestId);
}

/** Which of `uris` are cached, and where: `memory`, `disk` or `disk/memory`. Uncached ones are left out. */
function queryCache(uris: string[]): Promise<Record<string, "memory" | "disk" | "disk/memory">> {
  return loader().queryCache(uris);
}

/** `resolveAssetSource`: an asset id from `require("./a.png")` as a `{ uri, width, height, scale }`. */
function resolve(source: number | ImageURISource): ImageURISource | null {
  return resolveAssetSource(source) ?? null;
}

Object.assign(ImageComponent, { getSize, getSizeWithHeaders, prefetch, abortPrefetch, queryCache, resolveAssetSource: resolve });

/** RN's `Image` statics, on `Image`. */
export interface ImageStatics {
  getSize: typeof getSize;
  getSizeWithHeaders: typeof getSizeWithHeaders;
  prefetch: typeof prefetch;
  abortPrefetch: typeof abortPrefetch;
  queryCache: typeof queryCache;
  resolveAssetSource: typeof resolve;
}
