// What an addin's client files get from `import { id, has } from "tsps-addins"`, and what an extended file of main uses. client.cjs puts
// this file, runtime.js and data.json together in the build.
import { create } from "./runtime";
import data from "./data.json";

/** The number of a name, such as id("summoning:wolf"). */
export function id(name) {
    if (!Object.hasOwn(data.ids, name)) throw new Error(`No addin has the name "${name}"`);
    return data.ids[name];
}

/** Whether an addin is on: its version, or null. */
export const has = (name) => data.addins[name] ?? null;

/** Called by an extended file with its layers; `make` is the module of an extend file, which exports its function as default. */
export function extend(target, layers, live) {
    return create(target, layers.map((layer) => ({ ...layer, make: layer.make.default ?? layer.make })), live, { id, has });
}
