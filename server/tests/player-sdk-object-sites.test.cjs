"use strict";
// Map sites a quest gates (SDK row: "Map sites carry no quest gate"): objectSites marks them with `quests`, as skillMethods marks
// Herblore, so a script does not walk to Doric's anvil before Doric's Quest and get his chat instead of the smithing grid.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { scenario } = require("./helpers/scenario.cjs");
const WorldLocations = require("../plugins/player-sdk/WorldLocations.PlayerSdk");

test("objectSites: Doric's anvils carry their quest, an ordinary anvil none", async (t) => {
  const bot = await scenario(t, { at: [2950, 3448, 0] });
  const dorics = bot.sdk.read.objectSites({ name: "Anvil", near: { x: 2950, y: 3451, z: 0 }, radius: 3 });
  assert.ok(dorics.length > 0, "Doric's anvils are on the map");
  for (const site of dorics) assert.deepEqual(site.quests, ["Doric's Quest"], site.x + "," + site.y);
  const varrock = bot.sdk.read.objectSites({ name: "Anvil", near: { x: 3188, y: 3426, z: 0 }, radius: 5 });
  assert.ok(varrock.length > 0 && varrock.every((site) => site.quests === undefined), "the Varrock anvils are open to all");
  // A copy: a script changing it cannot change the table.
  dorics[0].quests.push("x");
  assert.deepEqual(WorldLocations.LOC_QUESTS[2031], ["Doric's Quest"]);
});

test("LOC_QUESTS is TSPS's own gate: DoricsQuest.Quest.js refuses these ids until the quest is complete", () => {
  const src = fs.readFileSync(path.join(__dirname, "../plugins/quests/quests/DoricsQuest.Quest.js"), "utf8");
  const anvil = Number(src.match(/DORICS_ANVIL_ID = (\d+)/)[1]), whetstone = Number(src.match(/DORICS_WHETSTONE_ID = (\d+)/)[1]);
  assert.match(src, /objectId !== DORICS_ANVIL_ID && objectId !== DORICS_WHETSTONE_ID \|\| quest\.isComplete\(event\.player\)\) return false/);
  assert.deepEqual(Object.keys(WorldLocations.LOC_QUESTS).map(Number).sort((a, b) => a - b), [anvil, whetstone].sort((a, b) => a - b));
});
