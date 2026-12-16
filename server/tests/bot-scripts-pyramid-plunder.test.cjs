// Pyramid Plunder script: the order it plays a room in (against a fake SDK; played live over the agent MCP).
// Run: node --test tests/bot-scripts-pyramid-plunder.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Scripts = require("../plugins/player-sdk/Script.PlayerSdk");
const { script } = require("../plugins/bots/bot-scripts/PyramidPlunderScript.plugin.js");
const def = Scripts.defineBotScript(script);

test("it is a script with its params (categories belong to plans)", () => {
  assert.equal(def.id, "pyramid_plunder");
  assert.equal(def.group, undefined);
  assert.deepEqual(Object.keys(def.params), ["runs", "sellAt"]);
});

test("it searches every urn once, the chest, opens and searches the sarcophagus, then picks a door until it leads on", async () => {
  const me = { x: 1927, y: 4477, z: 0 };
  const locs = [
    { name: "Urn", x: 1925, y: 4468, id: 1, options: ["Search", "Check for Snakes"] },
    { name: "Urn", x: 1926, y: 4468, id: 1, options: ["Search", "Check for Snakes"] },
    { name: "Grand Gold Chest", x: 1927, y: 4468, id: 2, options: ["Search"] },
    { name: "Sarcophagus", x: 1927, y: 4464, id: 3, options: ["Open", "Search"] },
    { name: "Tomb Door", x: 1923, y: 4466, id: 4, options: ["Pick-lock"] },
  ];
  const calls = [];
  const sdk = {
    getPlayer: () => ({ ...me }),
    getNearbyLocs: () => locs,
    findNearbyLoc: () => null,
    async waitForTicks() {},
  };
  const actions = {
    async interactLoc(loc, option) {
      calls.push(`${option} ${loc.name}`);
      // Picking the door leads on: the next room is far away.
      if (option === "Pick-lock") me.y = 4400;
    },
  };
  const ctx = { sdk, actions, log() {}, state: {}, params: Scripts.resolveParams(def, {}) };
  // The room() helper is private; the whole run is driven with a tomb position and one run.
  const run = Scripts.resolveParams(def, { runs: 1 });
  ctx.params = run;
  sdk.getInventory = () => [];
  sdk.findNearbyNpc = () => null;
  await def.run({ ...ctx, params: { ...run, runs: 1 } }).catch(() => null);
  assert.deepEqual(calls.slice(0, 6), ["Search Urn", "Search Urn", "Search Grand Gold Chest", "Open Sarcophagus", "Search Sarcophagus", "Pick-lock Tomb Door"]);
});
