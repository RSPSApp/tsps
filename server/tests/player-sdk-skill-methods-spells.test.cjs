"use strict";
// sdk.data.server.skillMethods: the spells that are not cast at a monster (kind "spell": alchemy, enchanting, the Lunar and Arceuus
// utility spells) and the Lunar and Arceuus teleports, each read from the code that casts it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

const costs = (row) => row.inputs.map((i) => `${i.count} ${i.name}`).sort();

test("skillMethods: the spells cast on items, on yourself and on the world", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "magic" });
  const spell = (name) => rows.find((m) => m.kind === "spell" && m.name === name);

  // Wiki: High Level Alchemy, level 55, 65 XP, 5 fire runes and a nature rune; free-to-play.
  const alchemy = spell("High Level Alchemy");
  assert.deepEqual([alchemy.level, alchemy.xp, alchemy.members, costs(alchemy)], [55, 65, false, ["1 Nature rune", "5 Fire rune"]]);
  assert.deepEqual(alchemy.at, { spell: "High Level Alchemy", spellbook: "normal", cast: "item" }, "no `on`: any item it may be cast on");
  assert.deepEqual([spell("Low Level Alchemy").level, spell("Low Level Alchemy").xp], [21, 31]);

  // Wiki: Superheat Item, level 43, 53 XP; steel takes the ore and two coal, and Smithing 30.
  const steel = rows.find((m) => m.kind === "spell" && m.at.spell === "Superheat Item" && m.name === "Steel bar");
  assert.deepEqual([steel.level, steel.xp, steel.outputs, steel.at.on, steel.skills], [43, 53, ["Steel bar"], "Iron ore", { Smithing: 30 }]);
  assert.deepEqual(costs(steel), ["1 Iron ore", "1 Nature rune", "2 Coal", "4 Fire rune"]);

  // Wiki (Blurite bar): 10 Smithing by the spell, 13 at a furnace.
  assert.deepEqual(spell("Blurite bar").skills, { Smithing: 10 });
  assert.deepEqual([spell("Blurite bar").members, spell("Blurite bar").quests], [true, ["The Knight's Sword"]]);

  // Wiki: Lvl-1 Enchant, level 7, 17.5 XP: a sapphire ring becomes a ring of recoil.
  const recoil = spell("Ring of recoil");
  assert.deepEqual([recoil.level, recoil.xp, recoil.at.spell, recoil.at.on, recoil.at.cast], [7, 17.5, "Lvl-1 Enchant", "Sapphire ring", "item"]);
  assert.deepEqual(costs(recoil), ["1 Cosmic rune", "1 Sapphire ring", "1 Water rune"]);

  // Ten bolts a cast, picked from a make menu.
  const opal = spell("Opal bolts (e)");
  assert.deepEqual([opal.level, opal.xp, opal.makes, opal.at.cast, opal.at.menu], [4, 9, 10, "self", "Opal bolts (e)"]);
  assert.ok(costs(opal).includes("10 Opal bolts"));

  // Wiki: Charge Water Orb, level 56, 66 XP, on the Obelisk of Water.
  const orb = spell("Water orb");
  assert.deepEqual([orb.level, orb.xp, orb.at.cast, orb.at.locs], [56, 66, "loc", ["Obelisk of Water"]]);
  assert.ok(costs(orb).includes("1 Unpowered orb"));
  assert.ok(bot.sdk.data.cache.objectSites({ name: "Obelisk of Water", limit: 1 }).length, "the obelisk is on the map");

  assert.equal(spell("Telekinetic Grab").at.cast, "ground");
  assert.deepEqual([spell("Banana").at.spell, spell("Peach").at.spell], ["Bones to Bananas", "Bones to Peaches"]);

  // Lunar: 40 Defence for the whole book; Dream Mentor for the spells that quest teaches (LunarSpells).
  const plank = spell("Oak plank");
  assert.deepEqual([plank.level, plank.xp, plank.at.spell, plank.at.on, plank.skills], [86, 90, "Plank Make", "Oak logs", { Defence: 40 }]);
  assert.deepEqual(plank.quests, ["Lunar Diplomacy", "Dream Mentor"]);
  assert.ok(costs(plank).includes("175 Coins"));
  assert.deepEqual([spell("Bow string").level, spell("Bow string").makes, spell("Bow string").quests], [76, 5, ["Lunar Diplomacy"]]);
  assert.deepEqual(spell("Apple pie").skills, { Defence: 40, Cooking: 30 });
  assert.equal(spell("Vengeance").xp, 112);
  assert.equal(spell("Humidify").at.cast, "self");
  assert.equal(spell("Heal Other").at.cast, "player");
  assert.equal(spell("Cure Plant").at.cast, "patch");

  // Arceuus: reanimation needs no quest, the other utility spells A Kingdom Divided (Wiki).
  const goblin = spell("Ensouled goblin head");
  assert.deepEqual([goblin.level, goblin.xp, goblin.at.spell, goblin.at.on, goblin.at.spellbook, goblin.quests],
    [16, 32, "Basic Reanimation", "Ensouled goblin head", "arceuus", undefined]);
  assert.equal(spell("Ensouled dragon head").at.spell, "Master Reanimation");
  const thrall = spell("Resurrect Lesser Ghost");
  assert.deepEqual([thrall.level, thrall.tools, thrall.quests], [38, [["Book of the Dead"]], ["A Kingdom Divided"]]);
  const offering = spell("Sinister Offering");
  assert.ok(offering.inputs.find((i) => i.any)?.any.includes("Dragon bones"));

  // The gates that are not quests (`unlocks`): the hard Fremennik diary (Wiki: Tan Leather, Recharge Dragonstone), the Mage Training
  // Arena's Bones to Peaches, and the pendant the Varrock Museum's necklace teaches after The Dig Site.
  assert.deepEqual(["Leather", "Black dragon leather", "Recharge Dragonstone"].map((name) => spell(name).unlocks), [["fremennik_hard_diary"], ["fremennik_hard_diary"], ["fremennik_hard_diary"]]);
  assert.deepEqual([spell("Peach").unlocks, spell("Banana").unlocks], [["bones_to_peaches"], undefined]);
  assert.deepEqual([spell("Digsite pendant (5)").unlocks, spell("Digsite pendant (5)").quests], [["digsite_pendant"], ["The Dig Site"]]);
  assert.equal(spell("Ring of recoil").unlocks, undefined);
  // Degrime does nothing without a grimy herb.
  const grimy = spell("Degrime").inputs.find((i) => i.any)?.any ?? [];
  assert.ok(grimy.includes("Grimy guam leaf") && grimy.includes("Grimy torstol"), `herbs: ${grimy.join(", ")}`);

  // Every spell takes runes, is a name the cache's spellbook has, and is listed once.
  const spells = rows.filter((m) => m.kind === "spell");
  assert.deepEqual(spells.filter((m) => !m.inputs.some((i) => / rune$/.test(i.name))).map((m) => m.name), []);
  assert.deepEqual(spells.filter((m) => !bot.core.CacheDefinitions.getSpellByName(m.at.spell)).map((m) => m.at.spell), []);
  const keys = spells.map((m) => `${m.at.spell}|${m.name}`);
  assert.deepEqual(keys.filter((key, i) => keys.indexOf(key) !== i), []);
});

test("skillMethods: every spell the cache's spellbooks hold and the game casts has a row", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "magic" });
  // (The SDK calls the cache's "Tele Block" Teleblock.)
  const plain = (name) => name.toLowerCase().replace(/ /g, "");
  const listed = new Set(rows.map((m) => plain(m.at.spell)));
  // Not cast for a method: the home teleports are free and pay nothing, two are the Leagues relic's (Transmute.LeagueRelics), one is for
  // Bounty Hunter's target only and three are the spellbook's own buttons.
  const NOT_METHODS = new Set(["alchemic convergence", "alchemic divergence", "back", "jewellery enchantments", "minigame teleport", "teleport to target"]);
  const missing = bot.core.CacheDefinitions.getSpellNames().filter((name) => !listed.has(plain(name)) && !NOT_METHODS.has(name) && !/home teleport/.test(name));
  assert.deepEqual(missing.sort(), []);
});

test("skillMethods: the Lunar and Arceuus teleports, and a corruption primed on the caster", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const rows = bot.sdk.data.server.skillMethods({ skill: "magic" });
  const cast = (name) => rows.find((m) => m.kind === "cast" && m.name === name);
  const moonclan = cast("Moonclan Teleport");
  assert.deepEqual([moonclan.level, moonclan.xp, moonclan.at.spellbook, moonclan.at.teleport, moonclan.quests],
    [69, 66, "lunar", { x: 2114, y: 3915, z: 0 }, ["Lunar Diplomacy"]]);
  assert.equal(cast("Tele Group Moonclan").at.spellbook, "lunar");
  assert.equal(cast("Barrows Teleport").at.spellbook, "arceuus");
  assert.deepEqual(cast("Barrows Teleport").quests, ["Priest in Peril"]);
  assert.equal(cast("Arceuus Library Teleport").xp, 9.5);
  // Two books have an Ape Atoll Teleport: a row each.
  assert.deepEqual(rows.filter((m) => m.name === "Ape Atoll Teleport").map((m) => m.at.spellbook).sort(), ["arceuus", "normal"]);
  // ArceuusSpells casts these from the spellbook, on nobody: a script that sent them at a monster got nothing.
  assert.deepEqual(["Lesser Corruption", "Greater Corruption", "Mark Of Darkness"].map((name) => cast(name).at.cast), ["self", "self", "self"]);
  assert.equal(cast("Wind Strike").at.cast, undefined);
  // Spells.MageArena refuses the three god spells outside the arena until each was cast a hundred times in it.
  assert.deepEqual(rows.filter((m) => m.unlocks?.includes("god_spell")).map((m) => m.name.toLowerCase()).sort(), ["claws of guthix", "flames of zamorak", "saradomin strike"]);
  // ArceuusQuestLock: Undead Grasp is refused without A Kingdom Divided, Ghostly Grasp is not.
  assert.deepEqual([cast("Undead Grasp").quests, cast("Ghostly Grasp").quests], [["A Kingdom Divided"], undefined]);
  assert.deepEqual([cast("Charge").at.cast, cast("Charge").quests], ["self", ["Mage Arena I"]]);
  // Crumble Undead: the undead only, by the names the world spawns.
  const undead = cast("Crumble Undead").targets;
  assert.ok(["Zombie", "Skeleton", "Ghost"].every((name) => undead.includes(name)), `undead: ${undead.join(", ")}`);
  assert.ok(!["Cow", "Goblin", "Guard"].some((name) => undead.includes(name)));
  assert.ok(cast("Inferior Demonbane").targets.includes("Lesser demon"));
  assert.equal(cast("Wind Strike").targets, undefined);
});
