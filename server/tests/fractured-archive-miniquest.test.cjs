// Run after `yarn build`: node --test tests/fractured-archive-miniquest.test.cjs
//
// The Fractured Archive miniquest (#8061): a full run does not complete it by itself. rsprox 241/900111 changes neither
// tfa_miniquest (16426) nor the completed miniquests (14162) at the completion message, and the account still logs in at
// 4 afterwards. See docs/fractured-archive.md, "Not done yet".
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

test("finishing the raid counts the run but leaves the miniquest at 4, then and at the next login", (t) => {
  const players = [actor(t), actor(t)];
  const counts = players.map((player) => varbit(player, MINIQUESTS_COMPLETED));
  for (const player of players) PM.emitCustomEvent("fractured-archive:miniquest-stage", { player, stage: Entry.STAGE.ENTERED });

  finishRaid(players);
  for (const [index, player] of players.entries()) {
    assert.equal(player.getAttribute(Records.ATTR).overall.completions, 1);
    const back = actor(t, { save: player });
    for (const seen of [player, back]) {
      assert.equal(varbit(seen, MINIQUEST), 4);
      assert.equal(varbit(seen, MINIQUESTS_COMPLETED), counts[index]);
    }
  }
});
