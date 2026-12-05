/**
 * `props` without `omit`, plus `extra`, copying property descriptors: a prop that is a getter
 * (dynamic in compiled JSX) stays one, so it stays reactive. Object spread would read it once.
 */
export function forward<P extends object>(props: P, omit: ReadonlySet<string>, extra: object = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (!omit.has(key)) Object.defineProperty(out, key, Object.getOwnPropertyDescriptor(props, key)!);
  }
  for (const key of Object.keys(extra)) Object.defineProperty(out, key, Object.getOwnPropertyDescriptor(extra, key)!);
  return out;
}
