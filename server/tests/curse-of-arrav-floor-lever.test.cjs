// Run after `yarn build`: node --test tests/curse-of-arrav-floor-lever.test.cjs
//
// The Curse of Arrav floor grid's lever (#8318). The map places the multiloc 55784
// ("coa_mastaba_floor_puzzle_lever") at 3735,4719 and 3863,4719; varbit 11483
// ("coa_floor_puzzle_disabled") shows Lever 50205 "Pull" at 0 and the pulled 50206 (no ops) at 1.
// The click names the parent, and nothing answered it. Wiki: the lever disables the coloured
// tiles; Transcript: "You pull the lever and hear a rumbling coming from the floor grid."
// Real map, real Player/PlayerSession/ClientConnection, native object_option packets in.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const PARENT = 55784;
const VARBIT = 11483;
const LINE = "You pull the lever and hear a rumbling coming from the floor grid.";
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, 1], [1, -1], [-1, -1]];

let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("coafloor" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(at);
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const said = [];
  const sender = p.getPacketSender();
  const sendString = sender.sendString;
  t.mock.method(sender, "sendString", function (text, ...rest) {
    said.push(String(text));
    return sendString.call(this, text, ...rest);
  });
  t.mock.method(sender, "sendMessage", (message) => { said.push(String(message)); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "curse_of_arrav").setStage(p, 20);
  sender.sendVarbit(VARBIT, 0);
  return { p, c, said };
}

async function pull(f, tile) {
  await f.c.dispatch([{ type: "object_option", id: PARENT, x: tile[0], y: tile[1], clickType: 1 }]);
  f.c.processTurnPackets();
  for (let i = 0; i < 12; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}

for (const tile of [[3735, 4719, 0], [3863, 4719, 0]]) {
  test(`Pull on the floor grid's lever at ${tile[0]},${tile[1]} disables the puzzle`, async (t) => {
    core.RegionManager.loadMapFiles(tile[0], tile[1]);
    const seen = [];
    const real = PM.emitObjectInteraction;
    t.mock.method(PM, "emitObjectInteraction", (event, ...rest) => {
      const result = real.call(PM, event, ...rest);
      seen.push({ objectId: event.objectId, child: event.definition?.id, handled: event.handled === true });
      return result;
    });
    const sides = SIDES.map(([dx, dy]) => new core.Location(tile[0] + dx, tile[1] + dy, 0))
      .filter((location) => !core.RegionManager.blocked(location, null));
    let f;
    for (const side of sides) {
      f = actor(t, side);
      await pull(f, tile);
      if (seen.length) break;
    }
    assert.ok(seen.length, "the packet reached the object handler from some side");
    assert.equal(seen[0].objectId, PARENT, "the click names the parent");
    assert.equal(seen[0].child, 50205, "the player sees Lever 50205");
    assert.equal(seen[0].handled, true, "the lever answers");
    assert.equal(f.p.getPacketSender().getVarbit(VARBIT), 1, "coa_floor_puzzle_disabled is set");
    assert.ok(f.said.some((text) => text.includes(LINE)), `said: ${f.said.join(" | ")}`);
  });
}

test("the pulled lever stays pulled across a login", async (t) => {
  const tile = [3863, 4719, 0];
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const f = actor(t, new core.Location(tile[0], tile[1] - 1, 0));
  f.p.setAttribute("quest.curse_of_arrav.bits", 1 << 9);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.equal(f.p.getPacketSender().getVarbit(VARBIT), 1);
});

// Rev 241-243 recordings (143 of 143 finished accounts): varbit 11483 is 1 at login once the quest is done.
test("a finished quest logs in with the floor puzzle disabled, pulled or not; an unfinished one without a pull does not", async (t) => {
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "curse_of_arrav");
  const at = new core.Location(3863, 4718, 0);
  const done = actor(t, at);
  quest.setStage(done.p, quest.completionValue);
  assert.equal(done.p.getAttribute("quest.curse_of_arrav.bits") ?? 0, 0, "control: never pulled");
  done.p.getPacketSender().sendVarbit(VARBIT, 0);
  PM.emitPlayerLogin({ player: done.p, username: done.p.getUsername() });
  assert.equal(done.p.getPacketSender().getVarbit(VARBIT), 1);
  const underway = actor(t, at);
  underway.p.getPacketSender().sendVarbit(VARBIT, 0);
  PM.emitPlayerLogin({ player: underway.p, username: underway.p.getUsername() });
  assert.equal(underway.p.getPacketSender().getVarbit(VARBIT), 0);
});

// Rev 241-243 recordings: 11481 and 11482 are 2 at login for the same finished accounts, pulled or not.
for (const [name, varbit] of [["north", 11481], ["south", 11482]]) {
  test(`a finished quest logs in with the ${name} mastaba lever at 2 without a pull; an unfinished one keeps 0`, async (t) => {
    const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "curse_of_arrav");
    const at = new core.Location(3863, 4718, 0);
    const done = actor(t, at);
    quest.setStage(done.p, quest.completionValue);
    assert.equal(done.p.getAttribute("quest.curse_of_arrav.bits") ?? 0, 0, "control: never pulled");
    done.p.getPacketSender().sendVarbit(varbit, 0);
    PM.emitPlayerLogin({ player: done.p, username: done.p.getUsername() });
    assert.equal(done.p.getPacketSender().getVarbit(varbit), 2);
    const underway = actor(t, at);
    underway.p.getPacketSender().sendVarbit(varbit, 0);
    PM.emitPlayerLogin({ player: underway.p, username: underway.p.getUsername() });
    assert.equal(underway.p.getPacketSender().getVarbit(varbit), 0);
  });
}
