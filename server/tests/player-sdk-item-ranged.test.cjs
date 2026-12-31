"use strict";
// sdk.data.item(id).ranged: which ammunition a ranged weapon fires (TSPS's RangedData, the table ranged combat fires from) and how far it
// reaches (as combat works it out, WeaponProfiles), so a script can choose arrows for its bow before it wields it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("sdk.data.item: a weapon's ticks between attacks, as combat finds them for its wielder; null for what is no weapon", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], equipment: ["Rune 2h sword"] });
  const { item, items } = bot.sdk.data;
  // Wiki: scimitar 4, longsword 5, battleaxe 6, two-handed sword 7, shortbow 4 (Rapid 3).
  assert.deepEqual([items.RUNE_SCIMITAR, items.RUNE_LONGSWORD, items.RUNE_BATTLEAXE, items.RUNE_2H_SWORD, items.SHORTBOW].map((id) => item(id).attackSpeed), [4, 5, 6, 7, 4]);
  assert.equal(item(items.RUNE_KITESHIELD).attackSpeed, null);
  assert.equal(item(items.LOBSTER).attackSpeed, null);
  const { WeaponProfiles } = require("../dist/game/content/combat/WeaponProfile");
  assert.equal(item(items.RUNE_2H_SWORD).attackSpeed, WeaponProfiles.attackSpeed(bot.player, -1), "what its wielder attacks at");
});

test("sdk.data.item: a bow names the arrows it fires and its range; a thrown weapon is its own ammunition; a scimitar is no ranged weapon", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { item, items } = bot.sdk.data;
  const shortbow = item(items.SHORTBOW).ranged;
  assert.ok(shortbow.ammo.includes(items.BRONZE_ARROW) && shortbow.ammo.includes(items.IRON_ARROW));
  assert.ok(!shortbow.ammo.includes(items.STEEL_ARROW), "a plain shortbow does not fire steel arrows");
  // A poisoned arrow fires as the plain one does, from the same bows.
  assert.deepEqual([883, 5616, 5622].filter((id) => !shortbow.ammo.includes(id)), []);
  assert.ok(!shortbow.ammo.includes(887), "nor a poisoned one");
  assert.deepEqual([shortbow.distance, shortbow.selfAmmo], [7, false]);
  assert.ok(item(items.OAK_SHORTBOW).ranged.ammo.includes(items.STEEL_ARROW));
  // The range combat uses (the cache's attack range): a longbow reaches 10 (Wiki), an Armadyl crossbow 8; Longrange adds 2, up to 10.
  assert.deepEqual([item(items.LONGBOW).ranged.distance, item(items.LONGBOW).ranged.longRange], [10, 10]);
  assert.deepEqual([item(items.ARMADYL_CROSSBOW).ranged.distance, shortbow.longRange], [8, 9]);
  // A dragon-tier crossbow's bolts, each once.
  const bolts = item(items.DRAGON_CROSSBOW).ranged.ammo;
  assert.ok(bolts.length > 0 && new Set(bolts).size === bolts.length, "no bolt listed twice");
  assert.equal(item(items.BRONZE_DART).ranged.selfAmmo, true);
  assert.equal(item(items.BRONZE_SCIMITAR).ranged, null);
  // A salamander has no Longrange style (WeaponProfiles: no longRangeFightType), so it reaches 1 on every style (Wiki: attack range 1).
  const salamander = item(items.ORANGE_SALAMANDER).ranged;
  assert.deepEqual([salamander.distance, salamander.longRange], [1, 1]);
  // A noted crossbow or a bank placeholder is no weapon (no weapon slot), though RangedWeapon follows it to the crossbow: no record.
  const dragonCrossbow = require("../dist/game/definition/ItemDefinition").ItemDefinition.forId(items.DRAGON_CROSSBOW);
  assert.ok(dragonCrossbow.getNoteId() > 0 && dragonCrossbow.getPlaceholderId() > 0);
  assert.deepEqual([item(dragonCrossbow.getNoteId()).ranged, item(dragonCrossbow.getPlaceholderId()).ranged], [null, null]);
  assert.equal(item(items.DRAGON_CROSSBOW).ranged.distance, 7);
  // The same table the game fires from: RangedWeapon.forItem answers what getFor answers for the wielded item.
  const { RangedWeapon } = require("../dist/game/content/combat/ranged/RangedData");
  assert.equal(RangedWeapon.forItem(items.SHORTBOW), RangedWeapon.SHORTBOW);
  assert.equal(RangedWeapon.forItem(items.BRONZE_SCIMITAR), undefined);
});

test("sdk.data.canWearWithStats: the levels alone, and with questDone the quest the game asks for before the item is worn", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { items, canWearWithStats, server } = bot.sdk.data, maxed = Array(7).fill(99);
  assert.equal(canWearWithStats(maxed, items.DRAGON_HALBERD), true, "as before: the quest is not asked about");
  const asked = [];
  const none = (quest) => { asked.push(quest); return false; };
  // Wiki: Dragon halberd after Regicide, dragon battleaxe after Heroes' Quest, rune platebody after Dragon Slayer I; a rune scimitar after none.
  assert.deepEqual([items.DRAGON_HALBERD, items.DRAGON_BATTLEAXE, items.RUNE_PLATEBODY, items.RUNE_SCIMITAR].map((id) => canWearWithStats(maxed, id, none)), [false, false, false, true]);
  assert.deepEqual(asked, ["Regicide", "Heroes' Quest", "Dragon Slayer I"]);
  assert.equal(server.canWearWithStats(maxed, items.DRAGON_HALBERD, (quest) => quest === "Regicide"), true);
  assert.equal(canWearWithStats(Array(7).fill(1), items.DRAGON_HALBERD, () => true), false, "the levels still count");
  // The exported table is the one the game refuses by.
  const { quests } = require("../plugins/quests/data/quest-equipment.json");
  const { wearQuest } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
  for (const { quest, items: names } of quests) for (const name of names) assert.equal(wearQuest(items[name]), quest, name);
});
