process.env.DISABLE_PLAYER_BOTS = "1";
// Run after `yarn build`: node --test tests/thieving-trapped-chests.test.cjs
//
// The 10 coins, nature rune and 50 coins chests (locs trapchest1 to trapchest3), through real object clicks on chests
// the map places, with a real Player and every plugin loaded. Levels, XP, loot and lock times are each chest's own
// Wiki page's; the lines and ticks are the Rogues' Castle chest's (rsprox.net recording 462). Opening a 10 coins chest
// used to hand over 10 coins a click, and the other two did nothing.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

/** One chest of each kind, with its Wiki facts; `hit` is the trap's damage at 99 Hitpoints. */
const CHESTS = [
  { name: "10 coins, East Ardougne", id: 11735, tile: [2673, 3307, 0], stand: [2674, 3307], level: 13, xp: 7.8, loot: { COINS: 10 }, line: "You find some coins inside.", lock: 12, hit: 14 },
  { name: "nature rune, East Ardougne", id: 11736, tile: [2671, 3301, 1], stand: [2672, 3301], level: 28, xp: 25, loot: { NATURE_RUNE: 1, COINS: 3 }, line: "You find a nature rune and some coins inside.", lock: 25, hit: 14 },
  { name: "50 coins, East Ardougne", id: 11737, tile: [2671, 3299, 1], stand: [2672, 3299], level: 43, xp: 125, loot: { COINS: 50 }, line: "You find some coins inside.", lock: 83, hit: 14 },
];
/** The other 10 coins chests: the Rogues' Den (which used to answer for all of them), Rellekka, the axe hut and the Pirates' Hideout. */
const OTHER_COIN_CHESTS = [
  { tile: [2612, 3314, 1], stand: [2612, 3315] }, { tile: [3053, 5037, 1], stand: [3052, 5037] },
  { tile: [2630, 3655, 0], stand: [2630, 3654] }, { tile: [3188, 3962, 0], stand: [3188, 3961] },
  { tile: [3044, 3951, 0], stand: [3043, 3951] }, { tile: [3044, 3957, 0], stand: [3043, 3957] },
];
const EMPTY = 11740;
let core;
let I;
let next = 7600;
let clock = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  for (const { tile: [x, y] } of [...CHESTS, ...OTHER_COIN_CHESTS]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** One game cycle in World.process's order: the tasks, then each player's movement and walk-to. */
function tick(...actors) {
  clock++;
  core.TaskManager.process();
  for (const { player } of actors) {
    player.getMovementQueue().process();
    core.TaskManager.processWalkTo(player.getIndex());
  }
  core.World.processCycle++;
  for (const { player } of actors) player.getCombat().getHitQueue().process(core.World.processCycle);
}
const ticks = (f, n) => { for (let i = 0; i < n; i++) tick(...[f].flat()); };

function actor(t, { tile, stand }, { thieving = 99, hitpoints = 99 } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("trapchest" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(stand[0], stand[1], tile[2]));
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.THIEVING, thieving, false).setCurrentLevels(core.Skill.THIEVING, thieving, false);
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, hitpoints, false).setCurrentLevels(core.Skill.HITPOINTS, hitpoints, false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection, inv: player.getInventory(), messages: [] };
  const sender = player.getPacketSender();
  for (const [method, index] of [["sendMessage", 0], ["sendTypedMessage", 1]]) {
    const send = sender[method].bind(sender);
    sender[method] = (...args) => { f.messages.push([clock, args[index]]); return send(...args); };
  }
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    require("../plugins/skills/thieving/TrappedChests.Thieving")._test.reset();
  });
  return f;
}

const shown = (tile) => core.MapObjects.getObjectsAt(new core.Location(...tile), null).map((o) => o.getId()).filter((id) => id >= 11735 && id <= EMPTY);
const thievingXp = (f) => f.player.getSkillManager().getExperience(core.Skill.THIEVING);
const at = (f, text) => f.messages.find(([, message]) => message === text)?.[0];
const texts = (f) => f.messages.map(([, message]) => message);

async function click(f, tile, option) {
  const [id] = shown(tile);
  const index = [...(core.CacheDefinitions.getObject(id).actions ?? [])].indexOf(option);
  assert.ok(index >= 0, `the cache offers ${option} on ${id}`);
  // The walk-to runs the option on the next cycle: that cycle is tick 0.
  clock = -1;
  await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: index + 1 }]);
  f.connection.processTurnPackets();
}

for (const chest of CHESTS) {
  test(`${chest.name}: Search for traps gives the loot and ${chest.xp} XP on tick 6, once until the chest locks again`, async (t) => {
    assert.deepEqual(shown(chest.tile), [chest.id], "the map places the chest");
    const f = actor(t, chest, { thieving: chest.level });
    const xp = thievingXp(f);
    await click(f, chest.tile, "Search for traps");
    ticks(f, 6); // 0-5
    assert.equal(f.inv.getAmount(I.COINS), 0, "nothing before tick 6");
    ticks(f, 1);
    assert.deepEqual(f.messages, [
      [0, "You search the chest for traps."], [0, "You find a trap on the chest."],
      [2, "You disable the trap."], [4, "You open the chest."], [6, chest.line],
    ]);
    for (const [key, amount] of Object.entries(chest.loot)) assert.equal(f.inv.getAmount(I[key]), amount, key);
    assert.ok(Math.abs(thievingXp(f) - xp - chest.xp) < 1, `${thievingXp(f) - xp} XP`);
    assert.deepEqual(shown(chest.tile), [EMPTY]);
    assert.equal(f.player.getHitpoints(), 99);

    // Looted: neither option gives anything, or hurts, until it locks again.
    const coins = f.inv.getAmount(I.COINS);
    for (const option of ["Open", "Search for traps"]) {
      f.messages.length = 0;
      await click(f, chest.tile, option);
      ticks(f, 1);
      assert.deepEqual(texts(f), ["The chest is empty."], option);
    }
    ticks(f, chest.lock - 2 - 1);
    assert.deepEqual(shown(chest.tile), [EMPTY], "a tick before it locks");
    ticks(f, 1);
    assert.deepEqual(shown(chest.tile), [chest.id], `locked again ${chest.lock} ticks after the loot`);
    assert.equal(f.inv.getAmount(I.COINS), coins);
    assert.equal(f.player.getHitpoints(), 99);
    f.messages.length = 0;
    await click(f, chest.tile, "Search for traps");
    ticks(f, 7);
    assert.equal(f.inv.getAmount(I.COINS), coins + chest.loot.COINS, "and pays again");
  });

  test(`${chest.name}: Open sets off the trap and gives nothing, however often`, async (t) => {
    const f = actor(t, chest);
    const xp = thievingXp(f);
    let hitpoints = 99;
    for (let i = 0; i < 3; i++) {
      f.messages.length = 0;
      await click(f, chest.tile, "Open");
      ticks(f, 4);
      const hit = Math.floor((hitpoints * 12) / 100) + 3;
      if (i === 0) assert.equal(hit, chest.hit);
      hitpoints -= hit;
      assert.deepEqual(f.messages, [[0, "You have activated a trap on the chest."]]);
      assert.equal(f.player.getHitpoints(), hitpoints, `hit ${i + 1}`);
    }
    assert.equal(f.inv.getAmount(I.COINS), 0);
    assert.equal(f.inv.getAmount(I.NATURE_RUNE), 0);
    assert.equal(thievingXp(f), xp);
    assert.deepEqual(shown(chest.tile), [chest.id], "the chest stays locked");
  });

  test(`${chest.name}: refused below ${chest.level} Thieving and with a full pack`, async (t) => {
    const low = actor(t, chest, { thieving: chest.level - 1 });
    await click(low, chest.tile, "Search for traps");
    ticks(low, 8);
    assert.deepEqual(texts(low), [`You need a Thieving level of at least ${chest.level} to do this.`]);
    assert.equal(low.inv.getAmount(I.COINS), 0);

    const full = actor(t, chest);
    for (let i = 0; i < 28; i++) full.inv.add(new core.Item(I.BRONZE_DAGGER, 1), false);
    await click(full, chest.tile, "Search for traps");
    ticks(full, 8);
    assert.deepEqual(texts(full), ["You don't have enough inventory space to take anything from the chest."]);
    assert.deepEqual(shown(chest.tile), [chest.id]);
  });
}

test("two players at one chest: only the first to finish is paid", async (t) => {
  const [chest] = CHESTS;
  const a = actor(t, chest);
  const b = actor(t, chest);
  await click(a, chest.tile, "Search for traps");
  await click(b, chest.tile, "Search for traps");
  ticks([a, b], 9);
  assert.equal(a.inv.getAmount(I.COINS) + b.inv.getAmount(I.COINS), 10);
  assert.equal([a, b].filter((f) => at(f, "The chest is empty.") !== undefined).length, 1);
});

test("every other 10 coins chest, the Rogues' Den's with them, is the same trapped chest", async (t) => {
  for (const chest of OTHER_COIN_CHESTS) {
    const { tile } = chest;
    assert.deepEqual(shown(tile), [11735], `${tile}`);
    const f = actor(t, chest);
    await click(f, tile, "Open");
    ticks(f, 3);
    assert.deepEqual(texts(f), ["You have activated a trap on the chest."], `${tile}`);
    assert.equal(f.player.getHitpoints(), 85, `${tile}`);
    assert.equal(f.inv.getAmount(I.COINS), 0, `${tile}`);
    await click(f, tile, "Search for traps");
    ticks(f, 7);
    assert.equal(f.inv.getAmount(I.COINS), 10, `${tile}`);
  }
});
