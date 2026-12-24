// Run after `yarn build`: node --test tests/holding-inventory-login.test.cjs
// holding_inventory_location (varbit 14283) is shared: the Head Butler in Death on the Isle (5) and the chest in Desert Treasure II's
// last cell (3) both hold a player's things on it. At login, with every plugin's login hook run, the client is left with the hold there is.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const HOLDING = 14283;
const BUTLER = "death-on-the-isle:held-gear";
const GEAR = { inventory: [[995, 5]], equipment: [] };
const DT2 = "desert-treasure-ii:", DT2_CHAPTERS = 7;
/** Locked up in the last cell by the Mysterious Figure, the chest outside it still to be searched. */
const IN_THE_CELL = { [DT2 + "medallions-placed"]: 7, [DT2 + "medallions-found"]: 15, [DT2 + "final-cell-active"]: true, [DT2 + "final-cell-gear"]: GEAR };

before(async () => {
  h.key = "death_on_the_isle";
  await h.setup([[1440, 2930]], { definitions: true });
});
after(() => h.teardown());

for (const [name, attributes, expected] of [
  ["the Head Butler has them", { [BUTLER]: GEAR }, 5],
  ["the last cell's chest has them", IN_THE_CELL, 3],
  ["nobody has them", {}, 0],
]) test(`login, ${name}: the client is left with ${expected}`, (t) => {
  const f = h.actor(t, { stage: 21, at: [1440, 2930, 0], attributes });
  if (attributes === IN_THE_CELL) h.quest("desert_treasure_ii").setStage(f.player, DT2_CHAPTERS);
  f.calls.length = 0;
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const sent = f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === HOLDING).map((call) => call.args[1]);
  assert.equal(sent.at(-1) ?? 0, expected, JSON.stringify(sent));
});
