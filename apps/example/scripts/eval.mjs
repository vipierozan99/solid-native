// Evaluates an expression in the running app's JS runtime and prints its value as JSON: for
// looking around (`__SOLID_NATIVE_TEST__.busy()`), not for committed tests.
//
//   pnpm e2e:eval '__SOLID_NATIVE_TEST__.busy()'
import { main, withApp } from "./attach.mjs";

main(async () => {
  const expression = process.argv.slice(2).join(" ");
  if (!expression) throw new Error("Usage: pnpm e2e:eval '<expression>'");
  await withApp(async (app) => console.log(JSON.stringify(await app.evaluate(expression), null, 2)));
});
