// Run after `yarn build`: node --test tests/elvarg-gone-once-slain.test.cjs
//
// Elvarg is killed once, in Dragon Slayer I (https://oldschool.runescape.wiki/w/Crandor_and_Karamja_Dungeon: "Elvarg can only be
// defeated once, during the quest"), and Dragon Slayer II sends the player back over the low wall to talk to Dallas Jones in her empty
// lair. A character whose quest was completed without the kill (an account setup, a save older than the kill's own mark) met her there.
//
// Real engine, as crandor-secret-wall.test.cjs: every plugin loaded, real Players, the wall clicked through ObjectActionPacketListener.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const LOW_WALL = 25161, WALL_X = 2846, WALL_Y = 9636;
const STAGE_CRANDOR = 9, STAGE_COMPLETE = 10;
const KILLED = "dragon-slayer:elvarg-killed";

let core;
let next = 5300;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(WALL_X, WALL_Y);
  PluginManager.emitServerStartup({});
});

function climbIn(stage, killed) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("lair" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(WALL_X - 1, WALL_Y, 0));
  player.needsPlacement = false;
  players.push(player);
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "dragon_slayer_i");
  assert.ok(quest, "Dragon Slayer I is registered");
  quest.setStage(player, stage);
  if (killed) player.setAttribute(KILLED, 1);
  new ObjectActionPacketListener().executeAction(player, LOW_WALL, WALL_X, WALL_Y, 1);
  for (let i = 0; i < 10; i++) {
    for (const each of players) {
      each.getMovementQueue().process();
      core.TaskManager.processWalkTo(each.getIndex());
    }
    core.TaskManager.process();
    for (const each of players) each.resetUpdating();
  }
  return { x: player.getLocation().getX(), elvarg: player.getPrivateArea()?.npc ?? null };
}

test("a character who has completed Dragon Slayer I finds the lair empty, however the quest was completed", () => {
  for (const killed of [true, false]) {
    const { x, elvarg } = climbIn(STAGE_COMPLETE, killed);
    assert.equal(x, WALL_X + 1, "over the wall");
    assert.equal(elvarg, null, `no Elvarg (kill marked: ${killed})`);
  }
});

test("she is still there for a character on the quest, until killed", () => {
  const met = climbIn(STAGE_CRANDOR, false);
  assert.equal(met.x, WALL_X + 1);
  assert.ok(met.elvarg, "Elvarg guards her lair");
  assert.equal(climbIn(STAGE_CRANDOR, true).elvarg, null, "killed: gone");
});
