"use strict";
// Map sites a quest gates (SDK row: "Map sites carry no quest gate"): objectSites marks them with `quests`, as skillMethods marks
// Herblore, so a script does not walk to Doric's anvil before Doric's Quest and get his chat instead of the smithing grid.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { scenario } = require("./helpers/scenario.cjs");
const WorldLocations = require("../plugins/player-sdk/data/WorldLocations.PlayerSdk");

test("objectSites: Doric's anvils carry their quest, an ordinary anvil none", async (t) => {
  const bot = await scenario(t, { at: [2950, 3448, 0] });
  const dorics = bot.sdk.data.cache.objectSites({ name: "Anvil", near: { x: 2950, y: 3451, z: 0 }, radius: 3 });
  assert.ok(dorics.length > 0, "Doric's anvils are on the map");
  for (const site of dorics) assert.deepEqual(site.quests, ["Doric's Quest"], site.x + "," + site.y);
  const varrock = bot.sdk.data.cache.objectSites({ name: "Anvil", near: { x: 3188, y: 3426, z: 0 }, radius: 5 });
  assert.ok(varrock.length > 0 && varrock.every((site) => site.quests === undefined), "the Varrock anvils are open to all");
  // A copy: a script changing it cannot change the table.
  dorics[0].quests.push("x");
  assert.deepEqual(WorldLocations.LOC_QUESTS[2031], ["Doric's Quest"]);
});

test("LOC_QUESTS is TSPS's own gate: DoricsQuest.Quest.js refuses these ids until the quest is complete", () => {
  const src = fs.readFileSync(path.join(__dirname, "../plugins/quests/quests/DoricsQuest.Quest.js"), "utf8");
  const anvil = Number(src.match(/DORICS_ANVIL_ID = (\d+)/)[1]), whetstone = Number(src.match(/DORICS_WHETSTONE_ID = (\d+)/)[1]);
  assert.match(src, /objectId !== DORICS_ANVIL_ID && objectId !== DORICS_WHETSTONE_ID \|\| quest\.isComplete\(event\.player\)\) return false/);
  const doric = Object.entries(WorldLocations.LOC_QUESTS).filter(([, quests]) => quests.includes("Doric's Quest")).map(([id]) => Number(id));
  assert.deepEqual(doric.sort((a, b) => a - b), [anvil, whetstone].sort((a, b) => a - b));
});

test("objectSites: the Lumbridge Castle range carries Cook's Assistant, as Cookers.Cooking.js refuses it until then; other ranges none", async (t) => {
  const src = fs.readFileSync(path.join(__dirname, "../plugins/skills/cooking/Cookers.Cooking.js"), "utf8");
  assert.match(src, /object\.getId\(\) === Common\.core\.ObjectIdentifiers\.COOKING_RANGE\) \{\s+const request = \{ player, key: "cooks_assistant"/);
  const ids = fs.readFileSync(path.join(__dirname, "../src/main/typescript/elvarg/util/ObjectIdentifiers.ts"), "utf8");
  const range = Number(ids.match(/COOKING_RANGE = (\d+);/)[1]);
  assert.deepEqual(WorldLocations.LOC_QUESTS[range], ["Cook's Assistant"]);
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const castle = bot.sdk.data.cache.objectSites({ name: /^cooking range$/i, near: { x: 3212, y: 3215, z: 0 }, radius: 2 });
  assert.ok(castle.length > 0, "the castle range is on the map");
  for (const site of castle) assert.deepEqual(site.quests, ["Cook's Assistant"], site.x + "," + site.y);
  const others = bot.sdk.data.cache.objectSites({ name: /^range$/i, near: { x: 3019, y: 3237, z: 0 }, radius: 2 });
  assert.ok(others.length > 0 && others.every((site) => site.quests === undefined), "Port Sarim's range is open to all");
});

// A multiloc (a loc whose look follows a varbit or varp) is named by its variants: its base type is often called "null" (the Restless
// Ghost's altar, 2146, shows the skull altar or the bare one). The client's cache holds the variants, so the map lists the loc under
// each variant's name and options, as the wiki does; whether a player sees one now is the scene's to say, not the map's.
test("objectSites: a multiloc whose base type has no name is listed under its variants' names (the Restless Ghost's altar)", async (t) => {
  const { CacheDefinitions } = require("../src/main/typescript/elvarg/game/cache/CacheDefinitions");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const base = CacheDefinitions.getObject(2146);
  assert.ok(Array.isArray(base?.transforms) && base.transforms.length > 0, "2146 is a multiloc");
  const names = [...new Set(base.transforms.filter((id) => id >= 0).map((id) => CacheDefinitions.getObject(id)?.name).filter((n) => n && n !== "null"))];
  assert.ok(names.length > 0, "a variant has a name: " + JSON.stringify(base.transforms));
  const sites = bot.sdk.data.cache.objectSites({ name: names[0], limit: 500 }).filter((s) => s.id === 2146);
  assert.ok(sites.length > 0, "the altar is listed under " + names[0]);
});

// Loc 10586 in Lumbridge Castle's courtyard is a Bush by default and a Bank chest by a varbit; a normal player sees the Bush. Listed as a
// Bank chest it must say so, or a caller takes it for the nearest bank (a Living Player bot did). The castle's booths are a booth with
// its own name (18491) and a multiloc whose default look is a booth (27291): neither carries the flag.
test("objectSites: a site listed by a look other than the multiloc's default carries variant: true; default looks and own names none", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const chest = bot.sdk.data.cache.objectSites({ name: "Bank chest", near: { x: 3220, y: 3217, z: 0 }, radius: 0 });
  assert.deepEqual(chest.map((s) => [s.id, s.variant]), [[10586, true]]);
  const booths = bot.sdk.data.cache.objectSites({ name: "Bank booth", near: { x: 3208, y: 3221, z: 2 }, radius: 4 });
  assert.ok(booths.length > 0 && booths.every((s) => s.variant === undefined), JSON.stringify(booths) + " Lumbridge Castle's booths have a name of their own");
});

test("map icons are still named by objects with a name of their own, not by a multiloc's variants", async (t) => {
  // With variant names beside the markers, 29 icons changed name (element 1270 "Shelves" to "Blood", 829 "Bookcase" to "Bed").
  const { CacheDefinitions } = require("../src/main/typescript/elvarg/game/cache/CacheDefinitions");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  bot.sdk.data.cache.objectSites({ name: "Anvil" });
  const markers = new Map();
  for (const { id, element } of CacheDefinitions.getMapIconObjects()) markers.set(element, [...(markers.get(element) ?? []), id]);
  const names = WorldLocations.nameElements(markers);
  assert.equal(names.get(1270), "Shelves");
  assert.equal(names.get(829), "Bookcase");
  assert.equal(names.get(44), "Pottery Oven");
});

test("objectSites: Cam Torum's Forge carries Perilous Moons from furnaces.json, as QuestFurnaces.Smithing refuses it; other furnaces none", async (t) => {
  const src = fs.readFileSync(path.join(__dirname, "../plugins/skills/smithing/QuestFurnaces.Smithing.js"), "utf8");
  assert.match(src, /if \(!gate \|\| Core\.questComplete\(player, gate\.quest\)\) return null;/);
  assert.deepEqual(require("../plugins/skills/data/furnaces.json").quests.Forge.quest, "perilous_moons");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const forges = bot.sdk.data.cache.objectSites({ name: "Forge" });
  assert.ok(forges.length > 0, "the Forge is on the map");
  for (const site of forges) assert.deepEqual(site.quests, ["Perilous Moons"], site.x + "," + site.y);
  const lumbridge = bot.sdk.data.cache.objectSites({ name: "Furnace", near: { x: 3226, y: 3254, z: 0 }, radius: 10 });
  assert.ok(lumbridge.length > 0 && lumbridge.every((site) => site.quests === undefined), "the Lumbridge furnace is open to all");
});

test("objectSites: by object id, however many others share its name (the mayor's stairs in The Feud are one Staircase of thousands)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const sites = (query) => bot.sdk.data.cache.objectSites(query).map((s) => [s.id, s.x, s.y, s.z]);
  const STAIRS = 6244, AT = [STAIRS, 3373, 2978, 0];
  assert.deepEqual(sites({ id: STAIRS }), [AT]);
  assert.deepEqual(sites({ name: "Staircase", id: [STAIRS] }), [AT], "with the name");
  assert.deepEqual(sites({ id: STAIRS, near: { x: 3222, y: 3218 }, radius: 20 }), [], "with a place");
  assert.deepEqual(sites({ id: 1e6 }), []);
  // A loc with no option to click, that a player uses items on: by its id as by its name.
  const CAULDRON = 2142, IT = [CAULDRON, 2893, 9831, 0];
  assert.deepEqual(sites({ id: CAULDRON }), [IT]);
  assert.deepEqual(sites({ name: "Cauldron of Thunder", id: CAULDRON }), [IT]);
  assert.deepEqual(sites({ name: /thunder/i, id: CAULDRON }), [IT]);
  assert.deepEqual(sites({ name: "Staircase", id: CAULDRON }), [], "not under another name");
  assert.deepEqual(sites({ id: [STAIRS, CAULDRON] }).sort((a, b) => b[0] - a[0]), [AT, IT]);
  assert.equal(bot.sdk.data.cache.objectSites({ id: CAULDRON })[0].name, "Cauldron of Thunder");
  assert.deepEqual(sites({ name: /thunder/i }), [], "a RegExp alone still finds clickable ones only");
});
