"use strict";

// What addin code gets from require("tsps-addins").

const engine = () => globalThis.__tspsAddins;

/** The number of an addin name: id("summoning:wolf_pouch"). Throws for a name that no installed addin has. */
function id(name) {
  const found = engine()?.ids.get(name);
  if (found === undefined) throw new Error(`No addin has the name ${JSON.stringify(name)}`);
  return found;
}

/** Whether an addin is installed and on. */
const has = (name) => Boolean(engine()?.addins.some((addin) => addin.name === name && addin.active));

module.exports = { id, has };
