// From server/: node --test tests/mining-every-mine-option.test.cjs (after yarn build).
// Issue #8341: limestone rocks offered Mine and nothing answered. A click on Mine on any loc the map places must be
// answered by something, as a click on a live rock always is. The rest checks the rocks that were unanswered: limestone
// (Wiki Limestone rock, revision 15372447), rocks3 and the limestone rock's "Pile of rock" mined out, the Chasm of
// Fire's infernal shale deposits (Wiki Infernal shale deposit, revision 15312931) and the Charred Dungeon's rubium
// deposits (Wiki Rubium deposit, revision 15370108; Rubium geode, revision 15226157). No recording mines any of them.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";

const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const Mining = require("../plugins/skills/Mining.plugin");
const InfernalShaleDeposit = require("../plugins/skills/mining/InfernalShaleDeposit.Mining");
const RubiumDeposit = require("../plugins/skills/mining/RubiumDeposit.Mining");

const NO_ORE = "There is currently no ore available in this rock.";
const NO_ORE_SOUND = 2661;
const RESPAWN_TIMER_SCRIPT = 5474;
const MINE = /^mine$/i;

// Placed locs whose Mine nothing answers, each for its own reason. A loc leaves this list when it is answered: the
// test fails until it is taken off, so the list only shrinks. A loc whose served form offers a fresh player no Mine
// (wyrmscraig_cliff_shortcut_blockage, vampyrium_stepping_shortcut_ending) is not clicked.
const KNOWN_GAPS = new Map([
  // Answered only in their own state: LunarDiplomacy at its quest stage, Guardians of the Rift during a game.
  ["lunar_mine_stalagmite_twin", "Lunar Diplomacy's stalagmites answer only at their quest stage"],
  ["lunar_mine_stalagmite_small", "Lunar Diplomacy's stalagmites answer only at their quest stage"],
  ["gotr_essence_tier_1", "Guardians of the Rift's parts answer only during a game"],
  ["gotr_essence_tier_1b", "Guardians of the Rift's parts answer only during a game"],
  ["gotr_essence_tier_1_large", "Guardians of the Rift's remains answer only during a game"],
  ["gotr_essence_tier_1_large_b", "Guardians of the Rift's remains answer only during a game"],
  ["gotr_essence_tier_2", "Guardians of the Rift's remains answer only during a game"],
  ["gotr_essence_tier_3", "Guardians of the Rift's remains answer only during a game"],
  // Features not made yet.
  ["zeah_cata_rock_mine", "the Catacombs of Kourend's rock shortcut"],
  ["fairytale2_enchanted_valley_rocks1", "the Enchanted Valley's rock golem (EnchantedValley.plugin.js: rocks wake nothing)"],
  ["fairytale2_enchanted_valley_rocks2", "the Enchanted Valley's rock golem (EnchantedValley.plugin.js: rocks wake nothing)"],
  ["fossil_volcano_chamber_blocked", "the Volcanic Mine's blocked chamber"],
  ["easter24_egg_rock", "the 2024 Easter event (discontinued)"],
  ["easter24_egg_rock2", "the 2024 Easter event (discontinued)"],
  ["easter24_egg_rock_priest", "the 2024 Easter event (discontinued)"],
]);

const gameval = (id) => CacheDefinitions.getLocNames().get(id);
const locId = (name) => CacheDefinitions.getLocId(name);
const objectAt = (id, x, y, z = 0) => MapObjects.get(id, new (PM.getCoreApi().Location)(x, y, z), null);

/** Listens to what the player is told: chat lines and sounds. */
function listen(player) {
  const said = [];
  const sounds = [];
  const sender = player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => { said.push(String(text)); return typed(type, text, ...rest); };
  const sound = sender.sendSoundEffect?.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { sounds.push(id); return sound?.(id, ...rest); };
  const message = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { said.push(String(text)); return message(text, ...rest); };
  return { said, sounds };
}

/** Clicks an option on a loc as the client does: the served definition, its option index, from the tile beside it. */
function click(player, object, option = "Mine") {
  const { x, y, z } = { x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ() };
  const definition = ObjectDefinition.forPlayer(object.getId(), player) ?? object.getDefinition();
  const ops = definition.getInteractions?.() ?? [];
  const clickType = ops.findIndex((op) => op && op.toLowerCase() === option.toLowerCase()) + 1;
  assert.ok(clickType > 0, `${gameval(object.getId())} offers ${option}`);
  return PM.emitObjectInteraction({
    player, object, definition, objectId: object.getId(), clickType, option: option.toLowerCase(),
    location: { x, y, z }, sourceLocation: { x: player.getLocation().getX(), y: player.getLocation().getY(), z }, handled: false,
  });
}

function stopMining(player) {
  PM.emitCustomEvent("player:interaction-cleared", { player });
  player.getMovementQueue().reset();
}

/** The placed locs of these ids in an area, by the map's own placements. */
function placed(ids, x0, y0, x1, y1, z = 0) {
  const found = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []) {
      if (ids.includes(object.getId())) found.push(object);
    }
  }
  return found;
}

test("every loc the map places with a Mine option is answered, but the known gaps", async (t) => {
  const s = await scenario(t, { skills: { mining: 99, agility: 99, crafting: 99, smithing: 99 }, inventory: ["Dragon pickaxe"] });
  const { core, player } = s;
  const first = new Map();
  for (const regionId of RegionManager.regions.keys()) {
    const template = core.readTemplateRegion(regionId);
    if (!template) continue;
    for (const chunk of template.chunks) for (const loc of chunk) {
      if (first.has(loc.id)) continue;
      const definition = CacheDefinitions.getObject(loc.id);
      const own = definition?.getInteractions?.() ?? definition?.actions ?? [];
      if (!own.some((op) => op && MINE.test(op))) continue;
      const bridge = template.settings[(1 << 12) | (loc.localX << 6) | loc.localY] & 2;
      const z = loc.plane - (bridge ? 1 : 0);
      if (z < 0 || z > 3) continue;
      first.set(loc.id, [(regionId >> 8) * 64 + loc.localX, (regionId & 0xff) * 64 + loc.localY, z]);
    }
  }
  assert.ok(first.size > 100, `${first.size} placed Mine locs`);

  const unanswered = [];
  for (const [id, [x, y, z]] of first) {
    RegionManager.loadMapFiles(x, y);
    const object = objectAt(id, x, y, z);
    if (!object) continue;
    const served = ObjectDefinition.forPlayer(id, player) ?? object.getDefinition();
    if (!(served.getInteractions?.() ?? []).some((op) => op && MINE.test(op))) continue; // another form is served
    player.setLocation(new core.Location(x, y - 1, z));
    if (!click(player, object)) unanswered.push(gameval(id));
    stopMining(player);
    player.getDialogueManager().reset?.();
  }
  const surprises = unanswered.filter((name) => !KNOWN_GAPS.has(name));
  assert.deepEqual(surprises, [], "Mine on these locs is not answered");
  const fixed = [...KNOWN_GAPS.keys()].filter((name) => !unanswered.includes(name));
  assert.deepEqual(fixed, [], "these known gaps are answered now: take them off KNOWN_GAPS");
});

// The Silvarea mine, east of Varrock: eight limestone rocks, all placed whole (issue #8341).
const SILVAREA = [3366, 3494, 3378, 3505];

test("limestone: one limestone a stage, the Pile of rock after the third, whole again 9 ticks later", async (t) => {
  const s = await scenario(t, { at: [3370, 3496], skills: { mining: 10 }, inventory: ["Bronze pickaxe"] });
  const { core, player } = s;
  const stages = ["limestone_rock1", "limestone_rock2", "limestone_rock3"].map(locId);
  const [rock] = placed([stages[0]], ...SILVAREA);
  assert.ok(rock, "Silvarea places a whole limestone rock");
  const { x, y } = { x: rock.getLocation().getX(), y: rock.getLocation().getY() };
  player.setLocation(new core.Location(x, y - 1, 0));
  const heard = listen(player);
  t.mock.method(Math, "random", () => 0);
  const xp = player.getSkillManager().getExperience(core.Skill.MINING);

  assert.equal(click(player, rock), true);
  assert.equal(Mining.isMiningActive(player), true);
  const seen = [stages[0]];
  for (let tick = 0; tick < 60 && seen.length < 4; tick++) {
    await s.ticks(1);
    const now = [...stages, locId("limestone_rock_noore")].find((id) => objectAt(id, x, y));
    if (now !== seen.at(-1)) seen.push(now);
  }
  assert.deepEqual(seen.map(gameval), ["limestone_rock1", "limestone_rock2", "limestone_rock3", "limestone_rock_noore"]);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.LIMESTONE), 3);
  assert.equal(heard.said.filter((line) => line === "You manage to mine some limestone.").length, 3);
  assert.equal(player.getSkillManager().getExperience(core.Skill.MINING) - xp, Math.floor(3 * 26.5), "26.5 XP a limestone");
  assert.equal(Mining.isMiningActive(player), false, "the miner stops at the Pile of rock");

  // The mined-out rock answers as the other mined-out rocks do.
  const pile = objectAt(locId("limestone_rock_noore"), x, y);
  assert.equal(pile.getDefinition().getName(), "Pile of rock");
  heard.said.length = 0;
  heard.sounds.length = 0;
  assert.equal(click(player, pile), true);
  assert.deepEqual(heard.said, [NO_ORE]);
  assert.ok(heard.sounds.includes(NO_ORE_SOUND));

  let back = 0;
  while (!objectAt(stages[0], x, y) && back < 20) { await s.ticks(1); back++; }
  assert.ok(back <= 9, `whole again after ${back} ticks`);
});

test("limestone: a rock left with one or two gone grows back whole after 39 or 19 ticks", async (t) => {
  const s = await scenario(t, { at: [3370, 3496], skills: { mining: 10 }, inventory: ["Bronze pickaxe"] });
  const { core, player } = s;
  const [whole, two, three] = ["limestone_rock1", "limestone_rock2", "limestone_rock3"].map(locId);
  t.mock.method(Math, "random", () => 0);
  for (const [goneTo, ticks] of [[two, 39], [three, 19]]) {
    const [rock] = placed([whole], ...SILVAREA);
    const { x, y } = { x: rock.getLocation().getX(), y: rock.getLocation().getY() };
    player.setLocation(new core.Location(x, y - 1, 0));
    click(player, rock);
    let waited = 0;
    while (!objectAt(goneTo, x, y) && waited < 40) { await s.ticks(1); waited++; }
    assert.ok(objectAt(goneTo, x, y), `${gameval(goneTo)} after mining`);
    stopMining(player);
    let grew = 0;
    while (!objectAt(whole, x, y) && grew < 60) { await s.ticks(1); grew++; }
    assert.ok(Math.abs(grew - ticks) <= 1, `${gameval(goneTo)} grew back whole after ${grew} ticks, the page's ${ticks}`);
  }
});

test("limestone: a miner at a part-mined rock that grows back mines on at the whole rock", async (t) => {
  const s = await scenario(t, { at: [3370, 3496], skills: { mining: 10 }, inventory: ["Bronze pickaxe"] });
  const { core, player } = s;
  const [whole, two] = ["limestone_rock1", "limestone_rock2"].map(locId);
  const [rock] = placed([whole], ...SILVAREA);
  const { x, y } = { x: rock.getLocation().getX(), y: rock.getLocation().getY() };
  player.setLocation(new core.Location(x, y - 1, 0));
  // Every roll fails after the first limestone: the miner swings on at the rock while it grows back.
  const limestone = () => player.getInventory().getAmount(core.ItemIdentifiers.LIMESTONE);
  t.mock.method(Math, "random", () => (limestone() === 0 ? 0 : 0.999));
  click(player, rock);
  let waited = 0;
  while (!objectAt(two, x, y) && waited < 40) { await s.ticks(1); waited++; }
  assert.ok(objectAt(two, x, y));
  await s.ticks(41);
  assert.ok(objectAt(whole, x, y), "grown back");
  assert.equal(Mining.isMiningActive(player), true, "still mining it");
  stopMining(player);
});

test("rocks3 placed mined out answers with no ore", async (t) => {
  const s = await scenario(t, { at: [3222, 3218], inventory: ["Bronze pickaxe"] });
  const { core, player } = s;
  const rocks3 = locId("rocks3");
  let object = null;
  for (const regionId of RegionManager.regions.keys()) {
    const template = core.readTemplateRegion(regionId);
    const loc = template?.chunks.flat().find((l) => l.id === rocks3 && l.plane === 0);
    if (!loc) continue;
    const x = (regionId >> 8) * 64 + loc.localX, y = (regionId & 0xff) * 64 + loc.localY;
    RegionManager.loadMapFiles(x, y);
    object = objectAt(rocks3, x, y);
    if (object) break;
  }
  assert.ok(object, "the map places rocks3");
  player.setLocation(new core.Location(object.getLocation().getX(), object.getLocation().getY() - 1, 0));
  const heard = listen(player);
  assert.equal(click(player, object), true);
  assert.deepEqual(heard.said, [NO_ORE]);
  assert.ok(heard.sounds.includes(NO_ORE_SOUND));
});

test("infernal shale: the minable deposit gives shale, and swaps with the depleted one every 450-500 ticks", async (t) => {
  const s = await scenario(t, { at: [1469, 10089], skills: { mining: 78 }, inventory: ["Dragon pickaxe"] });
  const { core, player } = s;
  const shale = InfernalShaleDeposit._test;
  const [one, two] = shale.SPOTS;
  const deposit = objectAt(56362, one.x, one.y);
  assert.ok(deposit, "the map's minable deposit");
  assert.ok(objectAt(56363, two.x, two.y), "the map's depleted one");
  const heard = listen(player);
  t.mock.method(Math, "random", () => 0);
  assert.equal(click(player, deposit), true);
  await s.ticks(6);
  assert.ok(player.getInventory().getAmount(core.ItemIdentifiers.INFERNAL_SHALE) >= 1);
  assert.ok(heard.said.includes("You manage to mine some infernal shale."));
  assert.ok(objectAt(56362, one.x, one.y), "an infinite deposit stands after a shale");

  // The world has ticked through the tests before this one: the first swap's wait is part spent.
  assert.ok(shale.state().wait <= 500);
  let ticks = 0;
  while (!objectAt(56362, two.x, two.y) && ticks < 501) { await s.ticks(1); ticks++; }
  assert.ok(objectAt(56363, one.x, one.y) && objectAt(56362, two.x, two.y), `swapped after ${ticks} ticks`);
  await s.ticks(1);
  assert.equal(Mining.isMiningActive(player), false, "the miner at the deposit that went stops");
  const { wait } = shale.state();
  assert.ok(wait >= 449 && wait <= 500, `the next swap waits ${wait} ticks`);
});

test("rubium: one deposit at a time; a deposit mined for its 400-500 ticks goes with its next geode, and the other comes back", async (t) => {
  const s = await scenario(t, { at: [2679, 8851], skills: { mining: 99 }, inventory: ["Dragon pickaxe"] });
  const { core, player } = s;
  const [one, two] = RubiumDeposit.SPOTS;
  await s.ticks(2);
  assert.ok(objectAt(RubiumDeposit.DEPOSIT_ID, one.x, one.y), "the first deposit starts active");
  assert.ok(objectAt(RubiumDeposit.EMPTY_ID, two.x, two.y), "the second starts mined out");

  const empty = objectAt(RubiumDeposit.EMPTY_ID, two.x, two.y);
  player.setLocation(new core.Location(two.x, two.y - 1, 0));
  const heard = listen(player);
  assert.equal(click(player, empty), true);
  assert.deepEqual(heard.said, [NO_ORE]);

  const scripts = [];
  const sender = player.getPacketSender();
  const script = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...rest) => { scripts.push(id); return script(id, ...rest); };
  t.mock.method(Math, "random", () => 0);
  // Three rounds: the map's deposit, the one held back at startup, then the first again, back after being mined out.
  for (const [mined, other] of [[one, two], [two, one], [one, two]]) {
    player.setLocation(new core.Location(mined.x, mined.y - 1, 0));
    assert.equal(click(player, objectAt(RubiumDeposit.DEPOSIT_ID, mined.x, mined.y)), true);
    let ticks = 0;
    while (objectAt(RubiumDeposit.DEPOSIT_ID, mined.x, mined.y) && ticks < 600) {
      await s.ticks(1);
      ticks++;
      // Bank the geodes as they come, so the inventory never fills.
      const geodes = player.getInventory().getAmount(core.ItemIdentifiers.RUBIUM_GEODE);
      if (geodes > 20) player.getInventory().delete(core.ItemIdentifiers.RUBIUM_GEODE, geodes);
    }
    assert.ok(ticks >= 400 && ticks <= 505, `the deposit at ${mined.x},${mined.y} went after ${ticks} ticks`);
    assert.ok(objectAt(RubiumDeposit.EMPTY_ID, mined.x, mined.y), "the deposit that went is the mined-out loc");
    assert.ok(objectAt(RubiumDeposit.DEPOSIT_ID, other.x, other.y), "the other came back");
    await s.ticks(2);
    assert.equal(Mining.isMiningActive(player), false);
  }
  assert.ok(heard.said.includes("You manage to mine a rubium geode."));
  await s.ticks(30);
  assert.ok(objectAt(RubiumDeposit.EMPTY_ID, one.x, one.y), "with no respawn of its own");
  assert.ok(!scripts.includes(RESPAWN_TIMER_SCRIPT), "and no respawn timer");
});

test("rubium: Varrock armour 2 adds a geode, as the Wiki's equipment list says", async (t) => {
  const s = await scenario(t, { at: [2679, 8851], skills: { mining: 99 }, inventory: ["Dragon pickaxe"], equipment: ["Varrock armour 2"] });
  const { core, player } = s;
  await s.ticks(2);
  const active = RubiumDeposit.SPOTS.find((spot) => objectAt(RubiumDeposit.DEPOSIT_ID, spot.x, spot.y));
  player.setLocation(new core.Location(active.x, active.y - 1, 0));
  t.mock.method(Math, "random", () => 0);
  click(player, objectAt(RubiumDeposit.DEPOSIT_ID, active.x, active.y));
  let ticks = 0;
  while (player.getInventory().getAmount(core.ItemIdentifiers.RUBIUM_GEODE) === 0 && ticks < 20) { await s.ticks(1); ticks++; }
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.RUBIUM_GEODE), 2);
  stopMining(player);
});

test("rubium geodes: Crack-open needs a hammer and a chisel, takes the first geode, and gives splinters by Mining level", async (t) => {
  const s = await scenario(t, { at: [2679, 8851], skills: { mining: 76 }, inventory: ["Rubium geode", "Rubium geode"] });
  const { core, player } = s;
  const I = core.ItemIdentifiers;
  const heard = listen(player);
  const crack = () => {
    const slot = player.getInventory().getSlotForItemId(I.RUBIUM_GEODE);
    return PM.emitItemAction({ player, interfaceId: 149, item: player.getInventory().getItems()[slot], itemId: I.RUBIUM_GEODE, slot,
      clickType: 1, option: "Crack-open", handled: false });
  };
  assert.equal(crack(), true);
  assert.deepEqual(heard.said, ["You need a hammer and a chisel."]);
  assert.equal(player.getInventory().getAmount(I.RUBIUM_GEODE), 2);

  player.getInventory().add(new core.Item(I.HAMMER, 1), true);
  player.getInventory().add(new core.Item(I.CHISEL, 1), true);
  t.mock.method(Math, "random", () => 0);
  assert.equal(crack(), true);
  assert.equal(player.getInventory().getAmount(I.RUBIUM_GEODE), 1);
  assert.equal(player.getInventory().getSlotForItemId(I.RUBIUM_GEODE), 1, "the first geode went");
  assert.equal(player.getInventory().getAmount(I.RUBIUM_SPLINTERS), 4, "4-8 at 76");

  const { splinters } = RubiumDeposit._test;
  for (const [level, least, most] of [[68, 3, 7], [75, 3, 7], [76, 4, 8], [83, 4, 8], [84, 5, 9], [91, 5, 9], [92, 6, 10], [99, 6, 10], [60, 2, 6], [40, 0, 3]]) {
    assert.equal(splinters(level, () => 0), least, `least at ${level}`);
    assert.equal(splinters(level, () => 0.999), most, `most at ${level}`);
  }
});
