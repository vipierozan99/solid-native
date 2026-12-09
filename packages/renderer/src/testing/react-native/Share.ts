// Stands in for `react-native/Libraries/Share/Share` under vitest: records what was shared and
// resolves as if the user picked a target.
export const shared: { content: { message?: string; url?: string; title?: string }; options?: object }[] = [];
export default {
  sharedAction: "sharedAction" as const,
  dismissedAction: "dismissedAction" as const,
  share: async (content: { message?: string; url?: string; title?: string }, options?: object) => {
    shared.push({ content, options });
    return { action: "sharedAction" as const };
  },
};
