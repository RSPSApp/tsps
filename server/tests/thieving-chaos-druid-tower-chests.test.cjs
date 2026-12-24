process.env.DISABLE_PLAYER_BOTS = "1";
// Run after `yarn build`: node --test tests/thieving-chaos-druid-tower-chests.test.cjs
//
// The Chaos Druid Tower dungeon's two blood-rune chests (issue #8337, loc trapchest4 at 2586,9734 and 2586,9737),
// through real object clicks on the chests the map places, with a real Player and the real plugins. The timeline and
// lines are the Rogues' Castle chest's (rsprox.net recording 462, the same trap-chest family); the level, XP, loot,
// damage formula, respawn and teleport destination are the Wiki's. Nothing answered either option before.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const NORTH = { tile: [2586, 9737, 0], stand: [2586, 9736] };
const SOUTH = { tile: [2586, 9734, 0], stand: [2586, 9733] };
const TELEPORT_TO = [2584, 3337, 0];
let core;
let I;
let closedId;
let emptyId;
let next = 7700;
let clock = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(NORTH.tile[0], NORTH.tile[1]);
  core.RegionManager.loadMapFiles(TELEPORT_TO[0], TELEPORT_TO[1]);
  closedId = core.CacheDefinitions.getLocId("trapchest4");
  emptyId = core.CacheDefinitions.getLocId("emptytrapchest");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** One game cycle in World.process's order: the tasks, then the player's movement and walk-to. */
function tick(f) {
  clock++;
  core.TaskManager.process();
  f.player.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.player.getIndex());
  core.World.processCycle++;
  f.player.getCombat().getHitQueue().process(core.World.processCycle);
}
const ticks = (f, n) => { for (let i = 0; i < n; i++) tick(f); };

function actor(t, chest, { thieving = 99, hitpoints = 99 } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("druidchest" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(chest.stand[0], chest.stand[1], chest.tile[2]));
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.THIEVING, thieving, false).setCurrentLevels(core.Skill.THIEVING, thieving, false);
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, hitpoints, false).setCurrentLevels(core.Skill.HITPOINTS, hitpoints, false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection, inv: player.getInventory(), messages: [], sounds: [], animations: [] };
  const sender = player.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { f.messages.push([clock, message]); return sendMessage(message); };
  const sendTyped = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, message, ...rest) => { f.messages.push([clock, message]); return sendTyped(type, message, ...rest); };
  const sendEffect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay, ...rest) => { f.sounds.push([clock, id, delay]); return sendEffect(id, loops, delay, ...rest); };
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { f.animations.push([clock, animation.getId()]); return perform(animation); };
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    Chests().reset();
  });
  return f;
}

const Chests = () => require("../plugins/skills/thieving/TrappedChests.Thieving")._test;
const kind = () => Chests().KINDS.find((row) => row.chest === "trapchest4");
const chestLocation = (chest) => new core.Location(...chest.tile);
const shownIds = (chest) => core.MapObjects.getObjectsAt(chestLocation(chest), null).map((o) => o.getId()).filter((id) => id === closedId || id === emptyId);

async function click(f, chest, option) {
  const shown = shownIds(chest)[0];
  const object = core.MapObjects.get(shown, chestLocation(chest), null);
  assert.ok(object, `the map places a chest at ${chest.tile}: ${shownIds(chest)}`);
  const index = [...(core.CacheDefinitions.getObject(shown).actions ?? [])].indexOf(option);
  assert.ok(index >= 0, `the cache offers ${option}`);
  // The walk-to runs the option on the next cycle: that cycle is tick 0, the capture's click tick.
  clock = -1;
  await f.connection.dispatch([{ type: "object_option", id: shown, x: chest.tile[0], y: chest.tile[1], clickType: index + 1 }]);
  f.connection.processTurnPackets();
}

const at = (f, text) => f.messages.find(([, message]) => message === text)?.[0];
const thievingXp = (f) => f.player.getSkillManager().getExperience(core.Skill.THIEVING);
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

test("the cache: trapchest4 is a Chest with Open and Search for traps, placed on both of the Wiki's tiles", () => {
  const def = core.CacheDefinitions.getObject(closedId);
  assert.equal(def.name, "Chest");
  assert.deepEqual([...def.actions].filter(Boolean), ["Open", "Search for traps"]);
  assert.deepEqual(shownIds(NORTH), [closedId]);
  assert.deepEqual(shownIds(SOUTH), [closedId]);
  assert.ok(emptyId > 0, "the looted appearance exists");
});

test("Search for traps: the recording's lines at ticks 0, 2, 4 and 6, then 2 blood runes, 500 coins, 250 XP, the chest empty and the teleport (Wiki)", async (t) => {
  const f = actor(t, NORTH);
  const xp = thievingXp(f);
  const lockedChest = core.CacheDefinitions.getSeqId("human_lockedchest");
  const openChest = core.CacheDefinitions.getSeqId("human_openchest");
  assert.equal([lockedChest, openChest].join(), "537,536", "the recording's animation ids");
  await click(f, NORTH, "Search for traps");
  ticks(f, 7); // ticks 0-6
  assert.equal(at(f, "You search the chest for traps."), 0);
  assert.equal(at(f, "You find a trap on the chest."), 0);
  assert.equal(at(f, "You disable the trap."), 2);
  assert.equal(at(f, "You open the chest."), 4);
  assert.equal(at(f, "You find some blood runes and coins inside."), 6);
  assert.deepEqual(f.animations.filter(([, id]) => id >= 0), [[0, lockedChest], [4, lockedChest], [6, openChest]]);
  assert.deepEqual(f.sounds.map(([tick, id]) => [tick, id]), [[2, 2402], [4, 52]]);
  assert.equal(f.inv.getAmount(I.BLOOD_RUNE), 2);
  assert.equal(f.inv.getAmount(I.COINS), 500);
  assert.equal(thievingXp(f) - xp, 250);
  assert.deepEqual(shownIds(NORTH), [emptyId], "the looted chest shows empty");
  assert.deepEqual(shownIds(SOUTH), [closedId], "the other chest is untouched");
  assert.deepEqual(where(f), NORTH.stand.concat(0), "still at the chest on the loot tick");
  ticks(f, 2); // 7-8
  assert.equal(at(f, "You have activated a trap on the chest."), 7);
  assert.deepEqual(where(f), TELEPORT_TO, "the second trap's teleport, to the house west of Elena");
  assert.equal(core.RegionManager.blocked(f.player.getLocation(), null), false);
});

test("a looted chest answers both options with the empty line and respawns 135 seconds on (Wiki)", async (t) => {
  const f = actor(t, SOUTH);
  await click(f, SOUTH, "Search for traps");
  ticks(f, 9);
  assert.deepEqual(shownIds(SOUTH), [emptyId]);
  const g = actor(t, SOUTH);
  await click(g, SOUTH, "Search for traps");
  ticks(g, 8);
  assert.equal(at(g, "The chest is empty."), 0);
  assert.equal(at(g, "You search the chest for traps."), undefined);
  assert.equal(g.inv.getAmount(I.BLOOD_RUNE), 0);
  await click(g, SOUTH, "Open");
  ticks(g, 3);
  assert.equal(at(g, "You have activated a trap on the chest."), undefined);
  assert.equal(g.player.getHitpoints(), 99, "no trap from an empty chest");
  assert.equal(kind().respawn, 225);
  // Looted on tick 6 of the first click (ticks 0-8 ran): 2 + 8 + 3 ticks have passed since.
  ticks(g, 225 - 2 - 8 - 3 - 1);
  assert.deepEqual(shownIds(SOUTH), [emptyId], "still empty a tick before the respawn");
  ticks(g, 1);
  assert.deepEqual(shownIds(SOUTH), [closedId], "the chest is back");
});

test("Open sets off the trap: the line, human_lockedchest and sound 2400, then a hit of (9 * Hitpoints + 225) / 50 and no loot (Wiki, recording 462)", async (t) => {
  const f = actor(t, NORTH);
  const xp = thievingXp(f);
  assert.equal(kind().damage(99), 22, "the Wiki's 'up to 22'");
  assert.equal(kind().damage(6), 6, "lethal at 6 Hitpoints (Wiki)");
  assert.equal(kind().damage(7), 6);
  await click(f, NORTH, "Open");
  ticks(f, 4);
  assert.equal(at(f, "You have activated a trap on the chest."), 0);
  assert.deepEqual(f.animations.filter(([, id]) => id >= 0), [[0, 537]]);
  assert.deepEqual(f.sounds.filter(([tick]) => tick === 0).map(([, id]) => id), [2400]);
  assert.ok(f.sounds.some(([tick, id, delay]) => tick === 1 && id >= 518 && id <= 521 && delay === 20), `the hurt voice on the hit tick: ${JSON.stringify(f.sounds)}`);
  assert.equal(f.player.getHitpoints(), 99 - 22);
  assert.equal(f.inv.getAmount(I.BLOOD_RUNE), 0);
  assert.equal(thievingXp(f), xp);
  assert.deepEqual(shownIds(NORTH), [closedId]);
  assert.deepEqual(where(f), NORTH.stand.concat(0), "no teleport from the trap");
});

test("below 59 Thieving nothing is searched; a full pack is refused before anything starts", async (t) => {
  const f = actor(t, NORTH, { thieving: 58 });
  await click(f, NORTH, "Search for traps");
  ticks(f, 8);
  assert.equal(at(f, "You need a Thieving level of at least 59 to do this."), 0);
  assert.equal(at(f, "You search the chest for traps."), undefined);
  assert.deepEqual(shownIds(NORTH), [closedId]);

  const g = actor(t, NORTH);
  for (let i = 0; i < 28; i++) g.inv.add(new core.Item(I.BRONZE_DAGGER, 1), false);
  await click(g, NORTH, "Search for traps");
  ticks(g, 8);
  assert.equal(at(g, "You don't have enough inventory space to take anything from the chest."), 0);
  assert.equal(at(g, "You search the chest for traps."), undefined);
  assert.equal(g.inv.getAmount(I.BLOOD_RUNE), 0);
  assert.deepEqual(shownIds(NORTH), [closedId]);
});

test("a pack filled after the click: the refusal on the loot tick, no loot, no XP, no teleport, the chest still closed", async (t) => {
  const f = actor(t, NORTH);
  const xp = thievingXp(f);
  await click(f, NORTH, "Search for traps");
  ticks(f, 3);
  for (let i = 0; i < 28; i++) f.inv.add(new core.Item(I.BRONZE_DAGGER, 1), false);
  ticks(f, 7);
  assert.equal(at(f, "You don't have enough inventory space to take anything from the chest."), 6);
  assert.equal(at(f, "You find some blood runes and coins inside."), undefined);
  assert.equal(thievingXp(f), xp);
  assert.deepEqual(shownIds(NORTH), [closedId]);
  assert.deepEqual(where(f), NORTH.stand.concat(0));
});

test("other chests still reach their own handlers: the Hemenster chest's Open is not answered by this plugin", () => {
  const { search, open } = Chests();
  const hemenster = core.MapObjects.get(11742, new core.Location(2639, 3424, 0), null) ?? { getId: () => 11742, getLocation: () => new core.Location(2639, 3424, 0) };
  const player = { getSkillManager: () => ({ getCurrentLevel: () => 99 }) };
  assert.equal(search({ player, object: hemenster }), false);
  assert.equal(open({ player, object: hemenster }), false);
});
