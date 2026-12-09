// Run after `yarn build`: node --test tests/horror-from-the-deep-doors.test.cjs
//
// Horror from the Deep's doors through the real Doors plugin (its PASS_THROUGH_GATES entries, opened by the
// quest with door:open). Real engine: every plugin, real Players and clicks sent through
// ObjectActionPacketListener.executeAction, so the route, movement queue, hooks and tick tasks run.
// Capture HorrorFromTheDeep (rev 243): the lighthouse doorway (ticks 603-615) swaps to
// horror_lighthouse_inactive while the player steps across, with sound 62, and is back two ticks later; the
// strange wall's far doors (ticks 830-833, 856-860) open with strangedoor_open (1626) and shut two ticks
// later with strangedoor_close (1625).
process.env.DISABLE_PLAYER_BOTS = "1";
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

const DOORWAY = [4577, 2509, 3636];
const FAR_RIGHT_DOOR = [4545, 2516, 10003];

let core;
let next = 4700;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(DOORWAY[1], DOORWAY[2]);
  core.RegionManager.loadMapFiles(FAR_RIGHT_DOOR[1], FAR_RIGHT_DOOR[2]);
  PluginManager.emitServerStartup({});
});

/** A player who has finished the quest, so the doorway and the far doors open without the copies. */
function actor(t, [x, y]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("hftdDoor" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  players.push(player);
  const sounds = [];
  t.mock.method(player.getPacketSender(), "sendSoundEffect", (id) => { sounds.push(id); return player.getPacketSender(); });
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "horror_from_the_deep");
  assert.ok(quest, "Horror from the Deep is registered");
  quest.complete(player);
  sounds.length = 0;
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, sounds };
}

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    for (const player of players) {
      player.getMovementQueue().process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
    core.TaskManager.process();
  }
}

function until(condition, limit = 12) {
  for (let i = 0; i < limit && !condition(); i++) tick();
  return condition();
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
const locAt = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null) != null;
const click = (player, [id, x, y]) => new ObjectActionPacketListener().executeAction(player, id, x, y, 1);

test("the lighthouse doorway carries the player in through the Doors plugin and is back two ticks later", (t) => {
  tick(12);
  assert.ok(locAt(...DOORWAY), "the doorway is in place");
  const { player, sounds } = actor(t, [2509, 3635]);
  click(player, DOORWAY);
  const inactive = core.CacheDefinitions.getLocId("horror_lighthouse_inactive");
  assert.ok(until(() => locAt(inactive, 2509, 3636)), "horror_lighthouse_inactive stands on the doorway");
  assert.ok(!locAt(...DOORWAY), "while the doorway is open");
  assert.ok(sounds.includes(62), `the doorway's sound (${sounds})`);
  assert.ok(until(() => at(player)[1] === 3636), `the player ends inside, at ${at(player)}`);
  assert.ok(until(() => locAt(...DOORWAY), 3), "the doorway is back two ticks later");
  assert.ok(!locAt(inactive, 2509, 3636));
});

test("the strange wall's far right door opens from the south with strangedoor_open and shuts with strangedoor_close", (t) => {
  tick(12);
  assert.ok(locAt(...FAR_RIGHT_DOOR), "the far right door is in place");
  const { player, sounds } = actor(t, [2516, 10002]);
  click(player, FAR_RIGHT_DOOR);
  const inactive = core.CacheDefinitions.getLocId("horror_far_right_door_inactive");
  assert.ok(until(() => locAt(inactive, 2516, 10002)), "the inactive door stands on the tile south");
  assert.ok(sounds.includes(1626), `strangedoor_open (${sounds})`);
  assert.ok(until(() => at(player)[1] === 10003), `the player is carried through, at ${at(player)}`);
  assert.ok(until(() => locAt(...FAR_RIGHT_DOOR), 3), "the door is back two ticks later");
  assert.ok(sounds.includes(1625), `strangedoor_close (${sounds})`);
  assert.ok(sounds.indexOf(1626) < sounds.indexOf(1625));
});
