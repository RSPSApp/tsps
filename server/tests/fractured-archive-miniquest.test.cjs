// Run after `yarn build`: node --test tests/fractured-archive-miniquest.test.cjs
//
// The Fractured Archive miniquest (#8061). Wiki: "Players need to complete a full run of the Fractured Archive raid in
// order to complete the miniquest." Completed is tfa_miniquest (16426) at 8, the cache quest row's endstate, and one
// more in the quest list's completed miniquests (14162).
// Real: the player, the raid object and its finish(), login and every plugin. No fight is played.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const MINIQUEST = 16426;
const MINIQUESTS_COMPLETED = 14162;
let core;
let Entry;
let Raid;
let Records;
let PlayerSave;
let next = 8061;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  ({ PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave"));
  Entry = require("../plugins/minigames/tfa/Entry.FracturedArchive");
  Raid = require("../plugins/minigames/tfa/RaidState.FracturedArchive");
  Records = require("../plugins/minigames/tfa/Records.FracturedArchive");
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { save = null } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("tfamini" + next);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.needsPlacement = false;
  if (save) PlayerSave.fromPlayer(save).applyToPlayer(player);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  PM.emitCustomEvent("player:bootstrap-complete", { player });
  return player;
}

const varbit = (player, id) => player.getPacketSender().getVarbit(id) ?? 0;

/** A raid of these players at its end. */
function finishRaid(players) {
  const raid = Object.create(Raid.Raid.prototype);
  Object.assign(raid, { players, finishedTicks: -1, elapsed: () => 2000, partySize: () => players.length });
  raid.finish();
}

test("entering the Archive does not complete the miniquest; finishing the raid does, for everyone in it, once", (t) => {
  const players = [actor(t), actor(t)];
  const counts = players.map((player) => varbit(player, MINIQUESTS_COMPLETED));
  for (const player of players) PM.emitCustomEvent("fractured-archive:miniquest-stage", { player, stage: Entry.STAGE.ENTERED });
  assert.deepEqual(players.map((player) => varbit(player, MINIQUEST)), [4, 4]);
  assert.deepEqual(players.map((player) => varbit(player, MINIQUESTS_COMPLETED)), counts);

  finishRaid(players);
  assert.deepEqual(players.map((player) => varbit(player, MINIQUEST)), [8, 8]);
  assert.deepEqual(players.map((player) => varbit(player, MINIQUESTS_COMPLETED)), counts.map((count) => count + 1));

  // Later runs enter at 4 again and finish again.
  for (const player of players) PM.emitCustomEvent("fractured-archive:miniquest-stage", { player, stage: Entry.STAGE.ENTERED });
  finishRaid(players);
  assert.deepEqual(players.map((player) => varbit(player, MINIQUEST)), [8, 8]);
  assert.deepEqual(players.map((player) => varbit(player, MINIQUESTS_COMPLETED)), counts.map((count) => count + 1));
});

test("the completion is saved, and a login shows and counts it", (t) => {
  const player = actor(t);
  const count = varbit(player, MINIQUESTS_COMPLETED);
  finishRaid([player]);
  const back = actor(t, { save: player });
  assert.equal(varbit(back, MINIQUEST), 8);
  assert.equal(varbit(back, MINIQUESTS_COMPLETED), count + 1);
});

test("a player whose records already have a full run completes it at login; one with only attempts does not", (t) => {
  for (const [completions, stage] of [[1, 8], [0, 4]]) {
    const old = actor(t);
    old.setAttribute(Entry.ATTR.MINIQUEST, Entry.STAGE.ENTERED);
    old.setAttribute(Records.ATTR, { overall: { attempts: 3, completions, time: {} } });
    const count = varbit(old, MINIQUESTS_COMPLETED);
    const back = actor(t, { save: old });
    assert.equal(varbit(back, MINIQUEST), stage);
    assert.equal(varbit(back, MINIQUESTS_COMPLETED), count + (stage === 8 ? 1 : 0));
  }
});
