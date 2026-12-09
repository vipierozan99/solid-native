// Stands in for `react-native/Libraries/PermissionsAndroid/PermissionsAndroid` under vitest: every
// permission is granted unless a test sets `permissions[name]` ("denied", "never_ask_again").
type Result = "granted" | "denied" | "never_ask_again";
export const permissions: Record<string, Result> = {};
export const requested: string[] = [];
const result = (name: string): Result => permissions[name] ?? "granted";
const PERMISSIONS = new Proxy({} as Record<string, string>, {
  get: (_, key) => (typeof key === "string" ? `android.permission.${key}` : undefined),
});
export default {
  PERMISSIONS,
  RESULTS: { GRANTED: "granted", DENIED: "denied", NEVER_ASK_AGAIN: "never_ask_again" },
  check: async (name: string): Promise<boolean> => result(name) === "granted",
  request: async (name: string): Promise<Result> => {
    requested.push(name);
    return result(name);
  },
  requestMultiple: async (names: string[]): Promise<Record<string, Result>> => {
    requested.push(...names);
    return Object.fromEntries(names.map((n) => [n, result(n)]));
  },
};
