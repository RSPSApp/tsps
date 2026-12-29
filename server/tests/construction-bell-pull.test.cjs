// Run after `yarn build`: node --test tests/construction-bell-pull.test.cjs
// Ringing the dining-room bell-pull (rsprox 274 rev229 ticks 4805-5632 with no servant hired,
// rsprox 2944 rev230 click t74 -> feedback t106 and click t887 with one): when the
// interaction executes, the spam "You ring the bell.",
// the outcome line (hire-first refusal or "The servant is on the way."), poh_bell_use_posh on
// the player, bell_pull_posh on the pull and synth 2192. Real engine: every plugin, a real
// Player, a real house, clicks through the object-interaction dispatcher.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.TSPS_CLANS_FILE = path.join(require("./helpers/isolated-plugin-runtime.cjs")("construction-bell-pull"), "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, House, Instance, Servants;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, PvpMode: false, TutorialIsland: false, WorldAdmin: false } };
  });
  try { PM.loadFromDirectory(path.resolve(__dirname, "../plugins")); }
  finally { noAdmin.mock.restore(); }
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Servants = require("../plugins/skills/construction/Servants.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 8801;
function player(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSession().setPlayer?.(p);
  p.setUsername("bellringer" + nextIndex++);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().remove(p); });
  return p;
}

function save(hired, buildable = "BELL_PULL") {
  const state = Instance.createDefaultHouseSave();
  state.owned = true;
  state.location = 1;
  state.rooms[1][3][4] = { roomKey: "BEDROOM", rotation: 0, furniture: { BED: "WOODEN_BED" } };
  state.rooms[1][3][5] = { roomKey: "BEDROOM", rotation: 0, furniture: { BED: "WOODEN_BED" } };
  state.rooms[1][5][4] = { roomKey: "DINING_ROOM", rotation: 0, furniture: { BELL_PULL: buildable } };
  if (hired) state.servant = { id: Servants.SERVANTS[0].id, pay: 16 };
  return state;
}

/** An owner in their house, with the packets the ring sends recorded in order. */
function bellHouse(t, hired, buildable = "BELL_PULL", locName = "poh_bellpull_2") {
  const owner = player(t);
  owner.setAttribute("construction:house", save(hired, buildable));
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  owner.moveTo(new core.Location(2954, 3224, 0));
  owner.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner, false), true);
  const house = House.houseFor(owner);
  t.after(() => core.TaskManager.cancelTasks(house));
  const sent = [];
  const sender = owner.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, text) => { sent.push(["spam", text]); return sender; });
  t.mock.method(sender, "sendSound", (id) => { sent.push(["sound", id]); return sender; });
  t.mock.method(sender, "sendObjectAnimation", (object, animation) => { sent.push(["locSeq", animation.getId()]); return sender; });
  t.mock.method(owner, "sendMessage", (text) => sent.push(["message", text]));
  t.mock.method(owner, "performAnimation", (animation) => sent.push(["seq", animation.getId()]));
  const pull = house.furnitureObjects.find(object => object.getId() === core.CacheDefinitions.getLocId(locName));
  assert.ok(pull, "the bell-pull stands in the dining room");
  return { owner, house, sent, pull };
}

function ring(owner, pull) {
  const at = pull.getLocation();
  const event = { player: owner, object: pull, objectId: pull.getId(), clickType: 1,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

const feedback = (sent) => sent.filter(([kind]) => ["spam", "seq", "locSeq", "sound"].includes(kind));

test("ringing the bell with a servant hired: spam, on-the-way line, posh anims and synth 2192 (rsprox-2944)", (t) => {
  const { owner, sent, pull } = bellHouse(t, true);
  assert.equal(ring(owner, pull).handled, true);
  assert.deepEqual(sent.filter(([kind]) => kind === "message"), [["message", "The servant is on the way."]]);
  assert.deepEqual(feedback(sent).slice(0, 4), [
    ["spam", "You ring the bell."],
    ["seq", core.CacheDefinitions.getSeqId("poh_bell_use_posh")],
    ["locSeq", core.CacheDefinitions.getSeqId("bell_pull_posh")],
    ["sound", 2192],
  ]);
});

test("ringing the crude rope pull with no servant hired plays the crude animations (rsprox-274 t4805)", (t) => {
  const { owner, sent, pull } = bellHouse(t, false, "ROPE_BELL_PULL", "poh_bellpull_1");
  assert.equal(ring(owner, pull).handled, true);
  assert.deepEqual(sent.filter(([kind]) => kind === "message"), [["message", "You must hire a servant from the Servants' Guild in Ardougne first."]]);
  assert.deepEqual(feedback(sent).slice(0, 4), [
    ["spam", "You ring the bell."],
    ["seq", core.CacheDefinitions.getSeqId("poh_bell_use_crude")],
    ["locSeq", core.CacheDefinitions.getSeqId("bell_pull_crude")],
    ["sound", 2192],
  ]);
});

test("ringing the bell with no servant hired refuses with the hire-first line, feedback intact (rsprox-274)", (t) => {
  const { owner, sent, pull } = bellHouse(t, false);
  assert.equal(ring(owner, pull).handled, true);
  assert.deepEqual(sent.filter(([kind]) => kind === "message"), [["message", "You must hire a servant from the Servants' Guild in Ardougne first."]]);
  assert.deepEqual(feedback(sent).slice(0, 4), [
    ["spam", "You ring the bell."],
    ["seq", core.CacheDefinitions.getSeqId("poh_bell_use_posh")],
    ["locSeq", core.CacheDefinitions.getSeqId("bell_pull_posh")],
    ["sound", 2192],
  ]);
});
