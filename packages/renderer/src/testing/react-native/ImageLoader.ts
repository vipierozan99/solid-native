// Stands in for `react-native/Libraries/Image/NativeImageLoaderAndroid` under vitest: images have
// the sizes a test gives them, and prefetches are recorded and cached.
type Size = { width: number; height: number };

const sizes = new Map<string, Size>();
const cached = new Set<string>();
/** The URIs `Image.prefetch` fetched, in order. */
export const prefetched: string[] = [];

/** Gives `uri` a size, for `Image.getSize`; without one it fails, as an unreachable image does. */
export function setImageSize(uri: string, width: number, height: number): void {
  sizes.set(uri, { width, height });
}

export function resetImageLoader(): void {
  sizes.clear();
  cached.clear();
  prefetched.length = 0;
}

function size(uri: string): Promise<Size> {
  const known = sizes.get(uri);
  if (!known) return Promise.reject(new Error(`No size for image ${uri} in this test: give it one with native.setImageSize(uri, width, height)`));
  cached.add(uri);
  return Promise.resolve({ ...known });
}

export default {
  getSize: size,
  getSizeWithHeaders: (uri: string, _headers: Record<string, string>) => size(uri),
  prefetchImage(uri: string, _requestId: number): Promise<boolean> {
    prefetched.push(uri);
    cached.add(uri);
    return Promise.resolve(true);
  },
  abortRequest(_requestId: number): void {},
  queryCache(uris: string[]): Promise<Record<string, "memory" | "disk" | "disk/memory">> {
    return Promise.resolve(Object.fromEntries(uris.filter((uri) => cached.has(uri)).map((uri) => [uri, "disk/memory" as const])));
  },
};
