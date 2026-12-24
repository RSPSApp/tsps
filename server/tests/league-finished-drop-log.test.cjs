// Run after `yarn build`: node --test tests/league-finished-drop-log.test.cjs
// A league's finished drops (data/league-combo-drops.json) in the collection log: the part's slot, line and popup, as
// in rsprox 227/910506 t2008 (a Bonecrusher necklace logs "Hydra tail"), 237/1156 t3115, 227/1837 t7061 and
// 237/1150 t15013. Real Players and every plugin loaded; the loot goes through the plugins' own events and claims.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const DATA = require("../plugins/modes/data/league-combo-drops.json");

const LINE = "New item added to your collection log: ";
/** Finished items that don't reach the log here: each raid's voucher logs on the claim, the ore pack logs its own (collection-log-packs.test.cjs). */
const ELSEWHERE = new Set(["leagues_megarare_voucher", "dragon_pickaxe"]);
const realRandom = Math.random;
let core;
let next = 9800;
const id = (gameval) => core.CacheDefinitions.getObjId(gameval);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real player of league 5 or 6, or a main one; `lines` are its collection log lines. */
function character(t, league = 0) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`finished${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  if (league) {
    player.setProfile("league");
    player.setAttribute("league:type", league);
  }
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => {
    if (String(text).startsWith(LINE)) lines.push(String(text).slice(LINE.length).replace(/<[^>]*>/g, ""));
    return send(text, ...rest);
  };
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return { player, lines };
}

const logged = (player, itemId) => {
  const query = { player, itemId, count: 0 };
  PM.emitCustomEvent("collection-log:obtained", query);
  return query.count;
};
const slots = (player) => {
  const query = { player };
  PM.emitCustomEvent("collection-log:slots", query);
  return query.count;
};
const nameOf = (itemId) => core.CacheDefinitions.getItem(itemId).name;
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** The NPCs a swap is limited to, and an ordinary hydra. */
const NPCS = { "Alchemical Hydra": "ALCHEMICAL_HYDRA", Hydra: "HYDRA", "Adamant dragon": "ADAMANT_DRAGON", "Rune dragon": "RUNE_DRAGON" };

/** One kill's loot, through "npc-drops:roll"; the log reads it once the handlers are done. */
async function kill(player, drops, npcName) {
  const event = { player, npcId: core.NpcIdentifiers[NPCS[npcName]], drops, countKill: false };
  PM.emitCustomEvent("npc-drops:roll", event);
  await settle();
  return event.drops;
}

test("every finished drop fills its part's slot under the part's name, once; a second one only adds to its count", async (t) => {
  for (const { source, part, finished, leagues, npcs, logName } of DATA.items) {
    if (ELSEWHERE.has(finished)) continue;
    for (const league of leagues) {
      const { player, lines } = character(t, league);
      const what = `${source}'s ${part} in league ${league}`;
      const [drop] = await kill(player, [{ itemId: id(part), amount: 1 }], npcs?.[0]);
      assert.equal(drop.itemId, id(finished), what);
      assert.equal(logged(player, id(part)), 1, what);
      assert.deepEqual(lines, [nameOf(id(logName === "finished" ? finished : part))], what);
      await kill(player, [{ itemId: id(part), amount: 1 }], npcs?.[0]);
      assert.equal(logged(player, id(part)), 2, what);
      assert.equal(lines.length, 1, what);
      assert.equal(slots(player), 1, what);
    }
  }
});

test("a part that also drops as itself shares the slot: one line; other loot and a main character's are as before", async (t) => {
  const { player, lines } = character(t, 5); // Raging Echoes: an ordinary hydra's tail stays a tail
  await kill(player, [{ itemId: id("hydra_tail"), amount: 1 }], "Hydra");
  await kill(player, [{ itemId: id("hydra_tail"), amount: 1 }], "Alchemical Hydra");
  assert.deepEqual(lines, ["Hydra tail"]);
  assert.equal(logged(player, id("hydra_tail")), 2);

  // A finished item is only its part's in the leagues that finish it.
  const main = character(t);
  const four = character(t, 4);
  for (const { finished } of DATA.items) {
    if (ELSEWHERE.has(finished)) continue;
    for (const each of [main, four]) PM.emitCustomEvent("collection-log:obtain", { player: each.player, itemId: id(finished), amount: 1 });
  }
  const five = character(t, 5);
  PM.emitCustomEvent("collection-log:obtain", { player: five.player, itemId: id("confliction_gauntlets"), amount: 1 });
  for (const each of [main, four, five]) {
    assert.deepEqual(each.lines, []);
    assert.equal(slots(each.player), 0);
  }
  await kill(main.player, [{ itemId: id("hydra_tail"), amount: 1 }], "Alchemical Hydra");
  assert.deepEqual(main.lines, ["Hydra tail"]);
});

test("the popup names the part too", async (t) => {
  const { player } = character(t, 6);
  const popups = [];
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    if (name === "notification:show" && payload.player === player) popups.push(payload.text);
    return emit.call(PM, name, payload);
  });
  PM.emitCustomEvent("collection-log:obtain", { player, itemId: id("ferocious_gloves"), amount: 1 });
  assert.deepEqual(popups, ["New item:<br><br><col=ffffff>Hydra leather</col>"]);
});

test("loot logged on the claim: the Theatre's chest once, and the raids' voucher as each raid's own weapon", (t) => {
  const Tob = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");
  const { player, lines } = character(t, 5);
  Tob.setLoot(player, [{ id: id("infernal_defender"), amount: 1, unique: true }]);
  Tob.logLoot(player);
  Tob.logLoot(player);
  assert.deepEqual(lines, ["Avernic defender hilt"]);
  assert.equal(logged(player, id("infernal_defender_hilt")), 1);

  const voucher = character(t, 5);
  Tob.setLoot(voucher.player, [{ id: id("leagues_megarare_voucher"), amount: 1, unique: true }]);
  Tob.logLoot(voucher.player);
  assert.equal(voucher.lines.length, 1);
  assert.equal(logged(voucher.player, id("scythe_of_vitur_uncharged")), 1);
  assert.equal(slots(voucher.player), 1);
});

test("the brimstone chest: its hasta fills the broken hasta's slot, and the line names the hasta", (t) => {
  const Chests = require("../plugins/objects/keychests/Chests.KeyChests");
  const chest = require("../plugins/objects/keychests/Data.KeyChests").get().chests.find((entry) => entry.key === "brimstone");
  // As recorded: "Broken dragon hasta" on a normal world (234/819 t8712), "Dragon hasta" in Raging Echoes (227/910489 t15738).
  for (const [league, given, line] of [[5, "brut_dragon_spear", "Dragon hasta"], [0, "broken_dragon_hasta", "Broken dragon hasta"]]) {
    const { player, lines } = character(t, league);
    player.getInventory().add(new core.Item(chest.keyId, 1), false);
    const object = new core.GameObject(chest.locId, new core.Location(1309, 3783, 0), 10, 0);
    Chests.openChest(chest, player, object);
    Math.random = () => 0; // the pre-roll and its first entry
    for (let i = 0; i < 4; i++) core.TaskManager.process();
    Math.random = realRandom;
    assert.equal(player.getInventory().getAmount(id(given)), 1);
    assert.deepEqual(lines, [line]);
    assert.equal(logged(player, id("broken_dragon_hasta")), 1);
  }
});
