"use strict";
// sdk.data.server.skillMethods: a Runecrafting row behind Mysterious ruins says how its altar is entered (at.entry), as Runecrafting.plugin checks
// it: the ruins and the tile beside them, a talisman used on them or a tiara worn. Without it a script knows the altar (in its own realm)
// but not how to get there.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("skillMethods: runecrafting rows name their ruins, the talismans that open them and the tiaras; Kourend's and the Astral altar have none", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "runecrafting" });
  const air = rows.find((m) => m.name === "Air rune");
  assert.deepEqual([air.at.entry.locs, air.at.entry.tile, air.at.entry.use, air.at.entry.wear],
    [["Mysterious ruins"], { x: 2983, y: 3288, z: 0 }, ["Air talisman", "Elemental talisman"], ["Air tiara", "Elemental tiara"]]);
  // A non-elemental altar takes the catalytic talisman and tiara (Runecrafting.plugin matchesRuins).
  const law = rows.find((m) => m.name === "Law rune");
  assert.deepEqual([law.at.entry.use, law.at.entry.wear], [["Law talisman", "Catalytic talisman"], ["Law tiara", "Catalytic tiara"]]);
  // The ruins are on the map under those ids: a script walks to the one beside the tile.
  const near = bot.sdk.data.cache.objectSites({ name: "Mysterious ruins", near: air.at.entry.tile, limit: 1 })[0];
  assert.ok(air.at.entry.locIds.includes(near.id) && near.distance <= 5, JSON.stringify(near));
  // Altars in the open have no entry: the Astral altar, and Kourend's Blood Altar (dark essence), while the true Blood Altar has ruins.
  assert.equal(rows.find((m) => m.name === "Astral rune").at.entry, undefined);
  const blood = rows.filter((m) => m.name === "Blood rune");
  assert.deepEqual(blood.map((m) => Boolean(m.at.entry)).sort(), [false, true]);
  assert.deepEqual(blood.find((m) => !m.at.entry).inputs[0].any, ["Dark essence fragments"]);
  // The Death Altar crafts only after Mourning's End Part II (Runecrafting.plugin canUseDeathAltar); an ordinary altar needs no quest.
  assert.deepEqual(rows.find((m) => m.name === "Death rune").quests, ["Mourning's End Part II"]);
  assert.equal(air.quests, undefined);
  // Wiki, Runecrafting: only the air, mind, water, earth, fire and body altars are free-to-play.
  const free = new Set(["Air rune", "Mind rune", "Water rune", "Earth rune", "Fire rune", "Body rune"]);
  assert.deepEqual(rows.filter((m) => m.members === free.has(m.name)).map((m) => m.name), [], "members matches the Wiki for every altar");
  // Every entry is one of the game's own ruins (RUINS_BY_ID), the way handleEnterRuins and handleTalismanOnRuins look them up.
  const entries = require("../plugins/skills/Runecrafting.plugin").ruinsEntries();
  assert.equal(rows.filter((m) => m.at.entry).length, entries.size, "one row with an entry per ruins");
});
