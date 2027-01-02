// Run after `yarn build`: node --test tests/brimstone-chest-without-value-warnings.test.cjs
// On a world without the ValueWarnings plugin nobody answers "drops:notices", and the Brimstone chest's opener still reads what
// came out, as the players beside them do.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/with-plugins-off.cjs")("ValueWarnings");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const messages = (s) => s.sdk.client.read.takeMessages().map((line) => (typeof line === "string" ? line : line.text));

test("the opener of the Brimstone chest reads the drop line", async (t) => {
  const opener = await scenario(t, { at: [1309, 3784, 0], name: "opener", inventory: [["Brimstone key", 1]] });
  const near = await scenario(t, { at: [1311, 3784, 0], name: "nearby" });
  assert.equal(PluginManager.loadedPlugins.includes("ValueWarnings"), false);
  messages(opener);
  messages(near);
  const run = await opener.run(async (sdk) => sdk.client.actions.interactLoc("Brimstone chest", "Unlock"), { maxTicks: 20 });
  assert.equal(run.reached, true, run.why);
  await opener.ticks(4);
  const heard = messages(near).filter((line) => line.includes("received a drop"));
  assert.equal(heard.length, 1);
  const own = messages(opener);
  assert.equal(own[own.indexOf("You find some treasure in the chest!") + 1], heard[0], own.join("\n"));
});
