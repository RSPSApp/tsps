"use strict";
// sdk.data.server.skillMethods: the Rune Essence mine's outcrops are a Mining row. Without it a script that wants to runecraft knew no way to
// essence: the mine is reached only by a wizard's Teleport (Runecrafting.plugin), refused until Rune Mysteries is done.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");

test("skillMethods: Mining lists rune essence (free) and pure essence (members, 30), reached by a wizard's Teleport after Rune Mysteries", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], spawns: true });
  const mining = bot.sdk.data.server.skillMethods({ skill: "mining" });
  const rune = mining.find((m) => m.name === "Rune essence"), pure = mining.find((m) => m.name === "Pure essence");
  assert.deepEqual([rune.kind, rune.level, rune.xp, rune.outputs, rune.members, rune.quests], ["gather", 1, 5, ["Rune essence"], false, ["Rune Mysteries"]]);
  assert.deepEqual([pure.level, pure.outputs, pure.members, pure.quests], [30, ["Pure essence"], true, ["Rune Mysteries"]]);
  assert.equal(rune.at.option, "Mine");
  assert.ok(rune.at.locs.some((n) => /^rune essence$/i.test(n)), JSON.stringify(rune.at.locs));
  // The way in: Aubury's (and the other wizards') Teleport, the option Runecrafting.plugin registers, and the quest it checks.
  assert.equal(rune.at.via.option, "Teleport");
  assert.ok(rune.at.via.npcs.includes("Aubury") && rune.at.via.npcs.includes("Archmage Sedridor"), JSON.stringify(rune.at.via.npcs));
  const src = fs.readFileSync(path.join(__dirname, "../plugins/skills/Runecrafting.plugin.js"), "utf8");
  assert.match(src, /api\.onNpcInteraction\(npcName, \{ Teleport: handleRuneEssenceTeleport \}\)/);
  assert.match(src, /if \(!hasCompletedRuneMysteries\(player\)\) \{\s*player\.sendMessage\(ESSENCE_REFUSAL\);/);
  // Aubury stands where a player finds him, in his rune shop in Varrock (the NPC spawn table: scenario `spawns`).
  const aubury = bot.sdk.data.server.npcClusters("names", ["aubury"], { x: 3222, y: 3218, z: 0 });
  assert.ok(aubury.length > 0 && Math.abs(aubury[0].x - 3253) < 10 && Math.abs(aubury[0].y - 3402) < 10, JSON.stringify(aubury).slice(0, 200));
});
