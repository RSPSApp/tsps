// Run after `yarn build`: node --test tests/fremennik-exiles-prison-entry.test.cjs
//
// The Fremennik Exiles (#5370): Enter on the Island of Stone cave (multiloc 37433 at 2464,4011, clicked through
// ObjectActionPacketListener) takes a player at any prison stage into Jormungand's Prison, and the prison NPCs stand on
// the recorded tiles. rsprox_transcripts/227/01768.txt tick 4139 oploc1 on 37433, tick 4142 the rebuild (rotation-0
// copy of this map) adds Jormungand 9289 at (2452, 10373) facing north, Bakuna 9294 at (2453, 10379), Typhor 9295 at
// (2455, 10382) and Vritra 9297 at (2451, 10382); the tick-4199 copy repeats Jormungand, Bakuna and Vritra.
// Real Player and NPCs, every plugin loaded, the cache map, World.process each tick; only the network is stubbed.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const OUTSIDE = [2465, 4010, 0];
const CAVE = [2464, 4011];
let core;
let next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(OUTSIDE[0], OUTSIDE[1]);
  core.RegionManager.loadMapFiles(2455, 10390);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage, attrs = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer(player);
  const username = `exilesprison${next++}`;
  player.setUsername(username);
  player.setLongUsername(core.Misc.stringToLongBigInt(username));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...OUTSIDE));
  assert.equal(core.World.getPlayers().add(player), true);
  for (let i = 0; i < 3 && player.isNeedsPlacement(); i++) core.World.process();
  player.setLocation(new core.Location(...OUTSIDE));
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  t.after(() => {
    PM.emitPlayerLogout({ player, username });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().remove(player);
  });
  for (const [k, v] of Object.entries(attrs)) player.setAttribute(k, v);
  QuestRuntime.getRegisteredQuests().findLast((q) => q.key === "the_fremennik_exiles").setStage(player, stage);
  return { player, messages };
}

const xy = (l) => [l.getX(), l.getY(), l.getZ()];
const ticks = (n) => { for (let i = 0; i < n; i++) core.World.process(); };

const TYPHOR_DEAD = { "quest.the_fremennik_exiles.typhor-dead": true };
const owned = (player, id) => core.NPC.ownedBy(player).filter((npc) => npc.getId() === id);

function enter(t, stage, attrs) {
  const f = actor(t, stage, attrs);
  new ObjectActionPacketListener().executeAction(f.player, 37433, ...CAVE, 1);
  ticks(6);
  assert.deepEqual(xy(f.player.getLocation()), [2455, 10390, 0], `stage ${stage}: entered the prison`);
  return f;
}

function tileOf(player, id) {
  const npcs = owned(player, id);
  assert.equal(npcs.length, 1, `one ${id} for the player`);
  return xy(npcs[0].getLocation());
}

for (const stage of [95, 100]) {
  test(`stage ${stage}: the cave leads in, and Bakuna, Typhor and Vritra stand on the recorded tiles`, (t) => {
    const { player } = enter(t, stage, {});
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.BAKUNA), [2453, 10379, 0]);
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.TYPHOR_2), [2455, 10382, 0]);
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.VRITRA), [2451, 10382, 0]);
  });
}

for (const stage of [105, 110]) {
  test(`stage ${stage}: after Typhor the cave leads in to the Jormungand on the recorded tile`, (t) => {
    const { player } = enter(t, stage, TYPHOR_DEAD);
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.THE_JORMUNGAND_3), [2452, 10373, 0]);
  });
}
