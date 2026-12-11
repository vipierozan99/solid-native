// The running app's state, by the names the babel preset gives signals, memos and stores
// (docs/testing.md, "App state"). Needs the debug build running and Metro.
//
//   pnpm e2e:state todo-list                        the state of the component that rendered it
//   pnpm e2e:state todo-list get todos              one value, as JSON
//   pnpm e2e:state todo-list set filter '"done"'    a write: the value is JSON
//   pnpm e2e:state --top                            state made at a module's top level
//   pnpm e2e:state row-b --index 1 …                the second view with that testID
//   pnpm e2e:state name --component TextInputDemo   a component around the view, by name
import { main, withApp } from "./attach.mjs";

const USAGE = "Usage: pnpm e2e:state <testID | --top> [--index n] [--component Name] [get <name> | set <name> <json>]";

main(async () => {
  const args = process.argv.slice(2);
  let index = 0;
  const at = args.indexOf("--index");
  if (at >= 0) {
    index = Number(args[at + 1]);
    if (!Number.isInteger(index)) throw new Error(USAGE);
    args.splice(at, 2);
  }
  let component;
  const named = args.indexOf("--component");
  if (named >= 0) {
    component = args[named + 1];
    if (!component) throw new Error(USAGE);
    args.splice(named, 2);
  }
  const [target, action, name, json] = args;
  if (!target || (action && !["get", "set"].includes(action)) || (action && !name) || (action === "set" && json === undefined)) throw new Error(USAGE);
  const testID = target === "--top" ? null : target;
  await withApp(async (app) => {
    const state = app.state(testID, { index, component });
    if (action === "get") console.log(JSON.stringify(await state.get(name), null, 2));
    else if (action === "set") {
      let value;
      try {
        value = JSON.parse(json);
      } catch {
        throw new Error(`The value must be JSON (a string in quotes: '"done"'): ${json}`);
      }
      await state.set(name, value);
      console.log(`${name} = ${JSON.stringify(await state.get(name))}`);
    } else await state.dump();
  });
});
