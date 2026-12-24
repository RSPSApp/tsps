process.env.DISABLE_PLAYER_BOTS = "1";
// Run after `yarn build`: node --test tests/item-on-item-recipes.test.cjs
//
// Items used on items that did nothing before, through real client messages with a real Player and every plugin loaded:
// a hammer on infernal eels (rsprox recording 543, a player breaking 113 of them), a knife on raw fish (Wiki: Fish
// offcuts, Fine fish offcuts, Haddock eye, Yellow fin, Marlin scales, Squid beak), the Ursine chainmace (recording
// 4096), and four small recipes from their Wiki pages: spicy tomato and minced meat, anti-odour salt, atlatl dart tips
// and dynamite(p).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const PLAIN = ["RAW_SHRIMPS", "RAW_ANCHOVIES", "RAW_SARDINE", "RAW_HERRING", "RAW_MACKEREL", "RAW_TROUT", "RAW_COD", "RAW_PIKE",
  "RAW_SALMON", "RAW_TUNA", "RAW_LOBSTER", "RAW_BASS", "RAW_SWORDFISH", "RAW_MONKFISH", "RAW_GIANT_KRILL", "RAW_HADDOCK", "RAW_SWORDTIP_SQUID"];
const FINE = ["RAW_SHARK", "RAW_SEA_TURTLE", "RAW_MANTA_RAY", "RAW_ANGLERFISH", "RAW_DARK_CRAB", "RAW_JUMBO_SQUID",
  "RAW_YELLOWFIN", "RAW_HALIBUT", "RAW_BLUEFIN", "RAW_MARLIN"];
let core;
let I;
let next = 7700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3093, 3492);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** One game cycle in World.process's order: the tasks, then the player's clicks and movement. */
function tick(f, n = 1) {
  for (let i = 0; i < n; i++) {
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    core.World.processCycle++;
  }
}

function actor(t, items, levels = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("offcuts" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3093, 3492, 0));
  player.needsPlacement = false;
  for (const name of ["COOKING", "FIREMAKING", "FLETCHING", "HERBLORE", "SMITHING"]) {
    const level = levels[name] ?? 99;
    player.getSkillManager().setMaxLevels(core.Skill[name], level, false).setCurrentLevels(core.Skill[name], level, false);
  }
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection, inv: player.getInventory(), messages: [], seqs: [] };
  const sender = player.getPacketSender();
  for (const [method, index] of [["sendMessage", 0], ["sendTypedMessage", 1]]) {
    const send = sender[method].bind(sender);
    sender[method] = (...args) => { f.messages.push(args[index]); return send(...args); };
  }
  const animate = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { f.seqs.push(animation.getId()); return animate(animation); };
  for (const [key, amount] of items) {
    if (core.ItemDefinition.forId(I[key]).isStackable()) f.inv.addItem(new core.Item(I[key], amount));
    else for (let i = 0; i < amount; i++) f.inv.addItem(new core.Item(I[key], 1));
  }
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return f;
}

const has = (f, key) => f.inv.getAmount(I[key]);
const slotsOf = (f, key) => f.inv.getItems().flatMap((item, slot) => (item?.getId() === I[key] ? [slot] : []));
const xpIn = (f, skill) => f.player.getSkillManager().getExperience(core.Skill[skill]);
const cookingXp = (f) => xpIn(f, "COOKING");
/** Druidic Ritual, which Herblore needs, without its XP. */
const learnHerblore = (f) => require("../plugins/quests/QuestRuntime").getRegisteredQuests()
  .find((quest) => quest.key === "druidic_ritual").complete(f.player, { experience: false });
/** The "How many do you wish to make?" menu's answer. */
const make = (f, amount) => {
  const menu = f.player.getCreationMenu();
  assert.ok(menu, "the make menu is open");
  f.player.getPacketSender().closeCreationMenu();
  menu.execute(menu.getItems()[0], amount);
};
/** The client's message for using one inventory item on another, handled on the player's next turn. */
const use = (f, a, b, at = slotsOf(f, b)[0]) => f.connection.dispatch([{
  type: "inventory_use_on", slot: slotsOf(f, a)[0], itemId: I[a], target: { kind: "inventory", slot: at, id: I[b] },
}]);
const walk = (f, x, y) => f.connection.dispatch([{ type: "move", x, y }]);

test("a hammer breaks the first infernal eel at once, then the rest every 3 ticks", async (t) => {
  const f = actor(t, [["HAMMER", 1], ["INFERNAL_EEL", 4]]);
  t.mock.method(Math, "random", () => 0);
  await use(f, "HAMMER", "INFERNAL_EEL", 4); // the last eel
  tick(f);
  assert.deepEqual(slotsOf(f, "INFERNAL_EEL"), [2, 3, 4], "the first eel went, not the one clicked");
  assert.deepEqual(slotsOf(f, "TOKKUL"), [1], "the TokKul takes its slot");
  assert.equal(has(f, "TOKKUL"), 14);
  assert.deepEqual(f.messages, ["You break open the infernal eel and extract some TokKul."]);
  assert.deepEqual(f.seqs, [7553]);
  tick(f, 2);
  assert.equal(has(f, "INFERNAL_EEL"), 3);
  tick(f);
  assert.equal(has(f, "INFERNAL_EEL"), 2);
  tick(f, 6);
  assert.equal(has(f, "INFERNAL_EEL"), 0);
  assert.equal(has(f, "TOKKUL"), 4 * 14);
  tick(f, 6);
  assert.equal(f.messages.length, 4, "nothing more once the eels are gone");
  assert.equal(cookingXp(f), 0);
});

test("each use breaks an eel, two in one tick as well, and it works eel on hammer", async (t) => {
  const f = actor(t, [["HAMMER", 1], ["INFERNAL_EEL", 5]]);
  await use(f, "HAMMER", "INFERNAL_EEL");
  await use(f, "HAMMER", "INFERNAL_EEL", 5);
  tick(f);
  assert.equal(has(f, "INFERNAL_EEL"), 3);
  await use(f, "INFERNAL_EEL", "HAMMER");
  tick(f);
  assert.equal(has(f, "INFERNAL_EEL"), 2);
});

test("an Imcando hammer has its own animation", async (t) => {
  const f = actor(t, [["IMCANDO_HAMMER", 1], ["INFERNAL_EEL", 1]]);
  await use(f, "IMCANDO_HAMMER", "INFERNAL_EEL");
  tick(f);
  assert.deepEqual(f.seqs, [8969]);
  assert.equal(has(f, "INFERNAL_EEL"), 0);
});

test("an eel gives TokKul 29 times in 35, shards 4 and an onyx bolt tip 2, in the Wiki's amounts", () => {
  const { rollLoot, LOOT, TOTAL_WEIGHT } = require("../plugins/skills/cooking/InfernalEel.Cooking")._test;
  assert.equal(TOTAL_WEIGHT, 35);
  const at = (...values) => rollLoot(() => values.shift());
  const seen = { tzhaar_token: 0, lava_shard: 0, xbows_bolt_tips_onyx: 0 };
  for (let i = 0; i < 35; i++) seen[at((i + 0.5) / 35, 0).item]++;
  assert.deepEqual(seen, { tzhaar_token: 29, lava_shard: 4, xbows_bolt_tips_onyx: 2 });
  assert.deepEqual(LOOT.map(({ item, min, max }) => [item, min, max]),
    [["tzhaar_token", 14, 20], ["lava_shard", 1, 5], ["xbows_bolt_tips_onyx", 1, 1]]);
  assert.deepEqual([at(0, 0).amount, at(0, 0.999).amount, at(29.5 / 35, 0.999).amount, at(0.999, 0.999).amount], [14, 20, 5, 1]);
});

test("a walk stops the breaking, and so does putting the hammer away", async (t) => {
  const f = actor(t, [["HAMMER", 1], ["INFERNAL_EEL", 5]]);
  await use(f, "HAMMER", "INFERNAL_EEL");
  tick(f);
  await walk(f, 3093, 3494);
  tick(f, 8);
  assert.equal(has(f, "INFERNAL_EEL"), 4);
  await use(f, "HAMMER", "INFERNAL_EEL");
  tick(f);
  f.inv.deleteNumber(I.HAMMER, 1);
  tick(f, 8);
  assert.equal(has(f, "INFERNAL_EEL"), 3);
});

test("an infernal eel is too hard to eat", async (t) => {
  const f = actor(t, [["INFERNAL_EEL", 1]]);
  await f.connection.dispatch([{ type: "inventory_action", slot: 0, itemId: I.INFERNAL_EEL, widgetId: 3214, option: "Eat" }]);
  tick(f);
  assert.deepEqual(f.messages, ["Removing the eel from the lava has caused it to harden. You don't want to test your teeth against one of these."]);
  assert.equal(has(f, "INFERNAL_EEL"), 1);
});

test("a knife cuts every raw fish on the Wiki's lists into its offcut, for 2 Cooking XP at level 1", async (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const items = [...PLAIN, ...FINE];
  const f = actor(t, [["KNIFE", 1], ...items.map((key) => [key, 1])], { COOKING: 1 });
  for (const [i, key] of items.entries()) {
    await use(f, "KNIFE", key);
    tick(f, 3);
    assert.equal(has(f, key), 0, key);
    assert.equal(has(f, "FISH_OFFCUTS"), Math.min(i + 1, PLAIN.length), key);
    assert.equal(has(f, "FINE_FISH_OFFCUTS"), Math.max(0, i + 1 - PLAIN.length), key);
  }
  assert.equal(cookingXp(f), 2 * items.length);
  assert.ok(f.seqs.length === items.length && f.seqs.every((id) => id === 13136));
  assert.equal(has(f, "KNIFE"), 1);
});

test("one fish every 3 ticks, and using the knife again does not speed it up", async (t) => {
  const f = actor(t, [["KNIFE", 1], ["RAW_TROUT", 8], ["RAW_SHARK", 2]]);
  await use(f, "KNIFE", "RAW_TROUT");
  tick(f);
  assert.equal(has(f, "RAW_TROUT"), 7, "the first on the click's tick");
  for (let i = 0; i < 6; i++) {
    await use(f, "RAW_TROUT", "KNIFE");
    tick(f);
  }
  assert.equal(has(f, "RAW_TROUT"), 5, "six more ticks of clicking: two more fish");
  tick(f, 6);
  assert.equal(has(f, "RAW_TROUT"), 3, "and the same pace left alone");
  // Another kind waits for the same 3 ticks, then goes on with its own kind.
  await use(f, "KNIFE", "RAW_SHARK");
  tick(f);
  assert.equal(has(f, "RAW_SHARK"), 2);
  tick(f, 8);
  assert.deepEqual([has(f, "RAW_SHARK"), has(f, "RAW_TROUT")], [0, 3]);
});

test("a fletching knife cuts fish, a walk stops the cutting and noted fish are left alone", async (t) => {
  const f = actor(t, [["FLETCHING_KNIFE", 1], ["RAW_LOBSTER", 5]]);
  await use(f, "FLETCHING_KNIFE", "RAW_LOBSTER");
  tick(f);
  assert.equal(has(f, "RAW_LOBSTER"), 4);
  await walk(f, 3093, 3494);
  tick(f, 8);
  assert.equal(has(f, "RAW_LOBSTER"), 4);
  const notes = I.RAW_LOBSTER + 1;
  assert.equal(core.ItemDefinition.forId(notes).isNoted(), true);
  f.inv.addItem(new core.Item(notes, 10));
  await f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: I.FLETCHING_KNIFE,
    target: { kind: "inventory", slot: f.inv.getSlotForItemId(notes), id: notes } }]);
  tick(f, 4);
  assert.deepEqual([f.inv.getAmount(notes), has(f, "FISH_OFFCUTS")], [10, 1]);
});

test("haddock, yellowfin, marlin and squid can give their extra item, at the Wiki's chances", async (t) => {
  const { fishTable, extraChance } = require("../plugins/skills/cooking/RawFish.Cooking")._test;
  const chance = (key, level) => extraChance(fishTable().get(I[key]).extra, level);
  for (const key of ["RAW_HADDOCK", "RAW_YELLOWFIN", "RAW_MARLIN"]) {
    assert.deepEqual([chance(key, 1), chance(key, 99)], [51 / 256, 1], key);
  }
  assert.deepEqual([chance("RAW_SWORDTIP_SQUID", 99), chance("RAW_JUMBO_SQUID", 1)], [1 / 1024, 1 / 512]);
  assert.equal(fishTable().get(I.RAW_SHARK).extra, undefined);

  t.mock.method(Math, "random", () => 0);
  for (const [fish, extra, amount, offcuts] of [["RAW_HADDOCK", "HADDOCK_EYE", 1, "FISH_OFFCUTS"], ["RAW_YELLOWFIN", "YELLOW_FIN", 3, "FINE_FISH_OFFCUTS"],
    ["RAW_MARLIN", "MARLIN_SCALES", 3, "FINE_FISH_OFFCUTS"], ["RAW_JUMBO_SQUID", "SQUID_BEAK", 1, "FINE_FISH_OFFCUTS"]]) {
    const f = actor(t, [["KNIFE", 1], [fish, 1]]);
    await use(f, "KNIFE", fish);
    tick(f);
    assert.deepEqual([has(f, extra), has(f, offcuts), has(f, fish)], [amount, 1, 0], fish);
  }
});

test("with a full pack the beak takes the squid's place and the offcuts drop", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, [["KNIFE", 1], ["RAW_SWORDTIP_SQUID", 27]]);
  const dropped = [];
  t.mock.method(core.ItemOnGroundManager, "registers", (player, item) => { dropped.push([item.getId(), item.getAmount()]); });
  await use(f, "KNIFE", "RAW_SWORDTIP_SQUID");
  tick(f);
  assert.deepEqual([has(f, "SQUID_BEAK"), has(f, "RAW_SWORDTIP_SQUID"), has(f, "FISH_OFFCUTS")], [1, 26, 0]);
  assert.deepEqual(dropped, [[I.FISH_OFFCUTS, 1]]);
});

test("a free world cuts no fish and breaks no eels", async (t) => {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  const f = actor(t, [["KNIFE", 1], ["HAMMER", 1], ["RAW_TROUT", 1], ["INFERNAL_EEL", 1]]);
  await use(f, "KNIFE", "RAW_TROUT");
  await use(f, "HAMMER", "INFERNAL_EEL");
  tick(f, 4);
  assert.deepEqual([has(f, "RAW_TROUT"), has(f, "INFERNAL_EEL"), f.seqs.length], [1, 1, 0]);
});

for (const [plain, spicy] of [["CHOPPED_TOMATO", "SPICY_TOMATO"], ["MINCED_MEAT", "SPICY_MINCED_MEAT"]]) {
  test(`spice or gnome spice on a ${plain} seasons the first one carried and is kept`, async (t) => {
    const f = actor(t, [["SPICE", 1], [plain, 3], ["GNOME_SPICE", 1]], { COOKING: 1 });
    await use(f, "SPICE", plain, 3); // the last bowl
    tick(f);
    assert.deepEqual([slotsOf(f, spicy), slotsOf(f, plain)], [[1], [2, 3]]);
    await use(f, plain, "GNOME_SPICE");
    tick(f);
    assert.deepEqual([slotsOf(f, spicy), slotsOf(f, plain)], [[1, 2], [3]]);
    assert.deepEqual([has(f, "SPICE"), has(f, "GNOME_SPICE"), cookingXp(f)], [1, 1, 0]);
    tick(f, 5);
    assert.equal(has(f, plain), 1, "one a use");
  });
}

test("elkhorn coral and five crab paste make 15 anti-odour salt for 11 Herblore XP, a tick after the choice and then every 3", async (t) => {
  const f = actor(t, [["PESTLE_AND_MORTAR", 1], ["ELKHORN_CORAL", 3], ["CRAB_PASTE", 17]], { HERBLORE: 49 });
  learnHerblore(f);
  const before = xpIn(f, "HERBLORE");
  await use(f, "CRAB_PASTE", "ELKHORN_CORAL");
  tick(f);
  make(f, 3);
  tick(f);
  assert.equal(has(f, "ANTI_ODOUR_SALT"), 15);
  tick(f, 2);
  assert.equal(has(f, "ANTI_ODOUR_SALT"), 15);
  tick(f);
  assert.equal(has(f, "ANTI_ODOUR_SALT"), 30);
  tick(f, 3);
  assert.deepEqual([has(f, "ANTI_ODOUR_SALT"), has(f, "ELKHORN_CORAL"), has(f, "CRAB_PASTE"), has(f, "PESTLE_AND_MORTAR")], [45, 0, 2, 1]);
  assert.equal(xpIn(f, "HERBLORE") - before, 33);
});

test("anti-odour salt needs 49 Herblore, five crab paste and a pestle and mortar", async (t) => {
  const refused = async (items, levels, text) => {
    const f = actor(t, items, levels);
    learnHerblore(f);
    await use(f, "ELKHORN_CORAL", "CRAB_PASTE");
    tick(f, 4);
    assert.equal(has(f, "ANTI_ODOUR_SALT"), 0);
    assert.equal(has(f, "ELKHORN_CORAL"), 1);
    if (text) assert.ok(f.messages.some((line) => line.replaceAll("<br>", " ") === text), JSON.stringify(f.messages));
  };
  const pestle = ["PESTLE_AND_MORTAR", 1];
  await refused([pestle, ["ELKHORN_CORAL", 1], ["CRAB_PASTE", 5]], { HERBLORE: 48 }, "You need a Herblore level of 49 to combine those.");
  await refused([pestle, ["ELKHORN_CORAL", 1], ["CRAB_PASTE", 4]], {}, "You don't have the right ingredients: 1 x Elkhorn coral 5 x Crab paste");
  await refused([["ELKHORN_CORAL", 1], ["CRAB_PASTE", 5]], {});
});

test("a chisel on a broken antler makes 100 atlatl dart tips for 10 Fletching XP at 74, every 4 ticks", async (t) => {
  const f = actor(t, [["CHISEL", 1], ["BROKEN_ANTLER", 3]], { FLETCHING: 74 });
  await use(f, "CHISEL", "BROKEN_ANTLER");
  tick(f);
  make(f, 2);
  tick(f);
  assert.equal(has(f, "ATLATL_DART_TIPS"), 100);
  tick(f, 3);
  assert.equal(has(f, "ATLATL_DART_TIPS"), 100);
  tick(f);
  assert.deepEqual([has(f, "ATLATL_DART_TIPS"), has(f, "BROKEN_ANTLER"), xpIn(f, "FLETCHING")], [200, 1, 20]);
  const low = actor(t, [["CHISEL", 1], ["BROKEN_ANTLER", 1]], { FLETCHING: 73 });
  await use(low, "CHISEL", "BROKEN_ANTLER");
  tick(low, 4);
  assert.deepEqual([has(low, "ATLATL_DART_TIPS"), has(low, "BROKEN_ANTLER")], [0, 1]);
});

for (const nightshade of ["CAVE_NIGHTSHADE", "NIGHTSHADE"]) {
  test(`one ${nightshade} poisons a pot of dynamite at 50 Firemaking, one every 2 ticks`, async (t) => {
    const f = actor(t, [["DYNAMITE", 3], [nightshade, 2]], { FIREMAKING: 50 });
    await use(f, nightshade, "DYNAMITE");
    tick(f);
    make(f, 28);
    tick(f);
    assert.equal(has(f, "DYNAMITE_P_"), 1);
    tick(f);
    assert.equal(has(f, "DYNAMITE_P_"), 1);
    tick(f);
    assert.deepEqual([has(f, "DYNAMITE_P_"), has(f, "DYNAMITE"), has(f, nightshade), xpIn(f, "FIREMAKING")], [2, 1, 0, 0]);
    tick(f, 5);
    assert.equal(has(f, "DYNAMITE_P_"), 2);

    const low = actor(t, [["DYNAMITE", 1], [nightshade, 1]], { FIREMAKING: 49 });
    await use(low, "DYNAMITE", nightshade);
    tick(low, 3);
    assert.deepEqual([low.messages, has(low, "DYNAMITE"), has(low, nightshade)], [["You need a Firemaking level of 50 to make that."], 1, 1]);
  });
}

test("the Claws of Callisto and Viggora's chainmace (u) make the Ursine chainmace (u) at 85 Smithing", async (t) => {
  for (const [a, b] of [["CLAWS_OF_CALLISTO", "VIGGORAS_CHAINMACE_U_"], ["VIGGORAS_CHAINMACE_U_", "CLAWS_OF_CALLISTO"]]) {
    const f = actor(t, [["COINS", 1], ["VIGGORAS_CHAINMACE_U_", 1], ["CLAWS_OF_CALLISTO", 1]], { SMITHING: 85 });
    await use(f, a, b);
    tick(f);
    assert.deepEqual(slotsOf(f, "URSINE_CHAINMACE_U_"), [1], "in the chainmace's slot");
    assert.deepEqual([has(f, "VIGGORAS_CHAINMACE_U_"), has(f, "CLAWS_OF_CALLISTO"), xpIn(f, "SMITHING")], [0, 0, 0]);
    const box = f.player.getDialogueManager().getCurrent();
    assert.equal(box.getItemId(), I.URSINE_CHAINMACE_U_);
    assert.equal(box.getText(), "You combine the Viggora's chainmace and the Claws of<br>Callisto together to form the Ursine chainmace.");
  }
  const low = actor(t, [["VIGGORAS_CHAINMACE_U_", 1], ["CLAWS_OF_CALLISTO", 1]], { SMITHING: 84 });
  await use(low, "CLAWS_OF_CALLISTO", "VIGGORAS_CHAINMACE_U_");
  tick(low);
  assert.deepEqual([low.messages, has(low, "URSINE_CHAINMACE_U_"), has(low, "CLAWS_OF_CALLISTO")], [["You need a Smithing level of 85 to make that."], 0, 1]);
  low.player.getSkillManager().setCurrentLevels(core.Skill.SMITHING, 85, false); // a dragonfruit pie or a dwarven stout
  await use(low, "CLAWS_OF_CALLISTO", "VIGGORAS_CHAINMACE_U_");
  tick(low);
  assert.equal(has(low, "URSINE_CHAINMACE_U_"), 1, "a boost counts");
});

test("a charged chainmace does not combine, and an unpaid one stays unpaid through combining and dismantling", async (t) => {
  const { UNPAID_META, dismantle } = require("../plugins/items/RevenantWeapons.plugin")._test;
  const charged = actor(t, [["VIGGORAS_CHAINMACE", 1], ["CLAWS_OF_CALLISTO", 1]]);
  await use(charged, "CLAWS_OF_CALLISTO", "VIGGORAS_CHAINMACE");
  tick(charged);
  assert.deepEqual([has(charged, "VIGGORAS_CHAINMACE"), has(charged, "CLAWS_OF_CALLISTO")], [1, 1]);

  const f = actor(t, [["VIGGORAS_CHAINMACE_U_", 1], ["CLAWS_OF_CALLISTO", 1]]);
  f.inv.getItems()[0].setMetaValue(UNPAID_META, true);
  await use(f, "CLAWS_OF_CALLISTO", "VIGGORAS_CHAINMACE_U_");
  tick(f);
  const made = f.inv.getItems()[0];
  assert.equal(made.getId(), I.URSINE_CHAINMACE_U_);
  assert.equal(made.getMetaValue(UNPAID_META), true);
  assert.equal(dismantle({ player: f.player, item: made }), true);
});
