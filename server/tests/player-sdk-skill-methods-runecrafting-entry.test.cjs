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
  // Each altar is worked by the option it shows: Kourend's two say Bind.
  const optionAt = (loc) => rows.find((m) => m.at.locs[0] === loc)?.at.option;
  assert.deepEqual(["Altar", "Blood Altar", "Soul Altar"].map(optionAt), ["Craft-rune", "Bind", "Bind"]);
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
  assert.equal(rows.filter((m) => m.at.entry && m.at.option === "Craft-rune").length, entries.size, "one Craft-rune row with an entry per ruins");
});

test("skillMethods: combination runes and elemental amulets are rows: the item used on another element's altar, entered by its ruins", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "runecrafting" });
  // Combination.Runecrafting: an earth rune on the Water altar makes mud runes, 13 Runecraft, 9.3 XP; the earth talisman is spent a use.
  const mud = rows.filter((m) => m.name === "Mud rune");
  assert.equal(mud.length, 2, "mud on the Water and the Earth altar");
  const onWater = mud.find((m) => m.at.use === "Earth rune");
  assert.deepEqual([onWater.level, onWater.xp, onWater.tools, onWater.inputs.map((i) => i.name), onWater.members],
    [13, 9.3, [["Earth talisman"]], ["Pure essence", "Earth rune"], true]);
  assert.equal(onWater.at.locId, rows.find((m) => m.name === "Water rune").at.locId, "the Water altar's id");
  assert.deepEqual(onWater.at.entry.use, rows.find((m) => m.name === "Water rune").at.entry.use, "entered by the Water ruins");
  assert.equal(onWater.at.option, undefined, "used on the altar, not Craft-rune");
  assert.equal(rows.filter((m) => /^(Mist|Dust|Mud|Smoke|Steam|Lava) rune$/.test(m.name)).length, 12);
  // Aether runes: soul runes on the Cosmic Altar with Magic Imbue, which no talisman replaces, and an aether catalyst a rune.
  const aether = rows.find((m) => m.name === "Aether rune"), cosmic = rows.find((m) => m.name === "Cosmic rune");
  assert.deepEqual([aether.level, aether.xp, aether.tools, aether.spell, aether.inputs.map((i) => i.name), aether.members],
    [90, 20, [], "Magic Imbue", ["Pure essence", "Soul rune", "Aether catalyst"], true]);
  assert.deepEqual([aether.at.locId, aether.at.entry], [cosmic.at.locId, cosmic.at.entry], "the Cosmic Altar, entered as for cosmic runes");
  // Sunfire.Runecrafting: a fire rune on a Shrine of Ralos, which stands in the open.
  const sunfire = rows.find((m) => m.name === "Sunfire rune");
  assert.deepEqual([sunfire.level, sunfire.xp, sunfire.tools, sunfire.inputs.map((i) => i.name), sunfire.at, sunfire.members],
    [33, 9, [], ["Pure essence", "Fire rune", "Sunfire splinters"], { locs: ["Shrine of Ralos"], npcs: [], use: "Fire rune" }, true]);
  assert.ok(bot.sdk.data.cache.objectSites({ name: "Shrine of Ralos", near: { x: 1701, y: 3085, z: 0 }, limit: 1 }).length, "on the map by that name");
  // ElementalAmulets.Runecrafting: an air diamond on the Air altar with an amulet of magic and 100 air runes.
  const air = rows.find((m) => m.name === "Amulet of air");
  assert.deepEqual([air.level, air.xp, air.at.use, air.inputs.map((i) => [i.name, i.count])],
    [18, 50, "Air diamond", [["Air diamond", 1], ["Amulet of magic", 1], ["Air rune", 100]]]);
});
