// Run after `yarn build`: node --test tests/fractured-archive-miniquest.test.cjs
//
// The Fractured Archive miniquest (#8061): a full normal run ends with the closing talk and tfa_miniquest (16426) at 8,
// counted in the completed miniquests (14162). Practice mode does not complete it (Wiki); an account that already won a
// run is completed at login. See docs/fractured-archive.md.
// Real: the player, the raid object and its finish(), login, QuestRuntime and every plugin. No fight is played.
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
const PRACTICE = 1;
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

/** A raid of these players at its end (a normal run unless `mode` says otherwise). */
function finishRaid(players, mode = 0) {
  const raid = Object.create(Raid.Raid.prototype);
  Object.assign(raid, { players, party: { mode }, finishedTicks: -1, elapsed: () => 2000, partySize: () => players.length });
  raid.finish();
}

/** Runs the closing talk each player was sent (the delayed start and every line's Continue), returning the lines said. */
function playClosing(players) {
  const said = new Map();
  for (const player of players) {
    player.getDialogueManager().startDialogues = (chain) => {
      const entries = [...chain.getDialogues().values()];
      said.set(player, entries.filter((entry) => typeof entry.getText === "function").map((entry) => entry.getText()));
      entries.filter((entry) => typeof entry.getText !== "function").forEach((entry) => entry.send(player));
    };
  }
  return said;
}

/** The delay before the talk is a task; run it at once. */
function immediateTasks(t) {
  const { submit } = core.TaskManager;
  core.TaskManager.submit = (task) => task.execute();
  t.after(() => { core.TaskManager.submit = submit; });
}

const quest = () => require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((entry) => entry.key === "the_fractured_archive");
const stages = (player) => [varbit(player, MINIQUEST), player.getAttribute(Entry.ATTR.MINIQUEST)];

test("the miniquest is a registered quest on the cache's miniquest row", () => {
  assert.ok(quest(), "registered with QuestRuntime");
  assert.equal(quest().varbitId, MINIQUEST);
  assert.equal(quest().completionValue, Entry.STAGE.COMPLETE);
});

test("a full normal run says the closing talk and completes the miniquest, counted and kept at login", (t) => {
  immediateTasks(t);
  const players = [actor(t), actor(t)];
  const said = playClosing(players);
  const counts = players.map((player) => varbit(player, MINIQUESTS_COMPLETED));
  for (const player of players) PM.emitCustomEvent("fractured-archive:miniquest-stage", { player, stage: Entry.STAGE.ENTERED });

  finishRaid(players);
  for (const [index, player] of players.entries()) {
    assert.equal(player.getAttribute(Records.ATTR).overall.completions, 1);
    const lines = said.get(player);
    assert.match(lines[0], /What happened\?$/);
    assert.equal(lines.at(-2), "Yes! Time to beat back our foes once more!");
    assert.equal(lines.at(-1), "The others depart.");
    const back = actor(t, { save: player });
    for (const seen of [player, back]) {
      assert.deepEqual(stages(seen), [8, 8]);
      assert.equal(varbit(seen, MINIQUESTS_COMPLETED), counts[index] + 1);
      assert.equal(quest().isComplete(seen), true);
    }
  }
});

test("a practice run does not complete the miniquest, then or at the next login, and says no closing talk", (t) => {
  immediateTasks(t);
  const players = [actor(t)];
  const said = playClosing(players);
  const count = varbit(players[0], MINIQUESTS_COMPLETED);
  PM.emitCustomEvent("fractured-archive:miniquest-stage", { player: players[0], stage: Entry.STAGE.ENTERED });

  finishRaid(players, PRACTICE);
  assert.equal(said.size, 0);
  assert.deepEqual(stages(players[0]), [4, 4]);
  assert.equal(varbit(players[0], MINIQUESTS_COMPLETED), count);
  assert.equal(quest().isComplete(players[0]), false);
  assert.equal(players[0].getAttribute(Records.ATTR)?.overall?.completions ?? 0, 0, "no overall completion is recorded");

  const back = actor(t, { save: players[0] });
  assert.deepEqual(stages(back), [4, 4], "nor does the next login complete it");
  assert.equal(quest().isComplete(back), false);
});

test("an account with a saved completion and the miniquest at 4 is completed at login", (t) => {
  const old = actor(t);
  PM.emitCustomEvent("fractured-archive:miniquest-stage", { player: old, stage: Entry.STAGE.ENTERED });
  old.setAttribute(Records.ATTR, { overall: { completions: 3 } });
  const count = varbit(old, MINIQUESTS_COMPLETED);

  const back = actor(t, { save: old });
  assert.deepEqual(stages(back), [8, 8]);
  assert.equal(varbit(back, MINIQUESTS_COMPLETED), count + 1);
});

test("an account with no completion stays at 4 at login", (t) => {
  const old = actor(t);
  PM.emitCustomEvent("fractured-archive:miniquest-stage", { player: old, stage: Entry.STAGE.ENTERED });
  assert.deepEqual(stages(actor(t, { save: old })), [4, 4]);
});

test("the ::quest stage path (setStage) moves the miniquest and its counts", (t) => {
  const player = actor(t);
  const count = varbit(player, MINIQUESTS_COMPLETED);
  quest().setStage(player, 8);
  assert.deepEqual(stages(player), [8, 8]);
  assert.equal(varbit(player, MINIQUESTS_COMPLETED), count + 1);
  quest().setStage(player, 0);
  assert.deepEqual(stages(player), [0, 0]);
});
