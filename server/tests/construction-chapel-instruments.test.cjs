// Run after `yarn build`: node --test tests/construction-chapel-instruments.test.cjs
//
// #6964: Play on the chapel's windchimes (13214), bells (13215) and organ (13216), from rsprox.net
// rec 2849 (rev 229, every click in building mode): windchimes human_use_windchimes + loc anim
// windchimes + synth 2225; bells human_use_windchimes + loc anim musical_bells + synth 932; organ
// human_use_chapel_organ + jingle 72, restarted by each click. No message or interface.
// docs/construction.md, "Chapel instruments". Real engine: every plugin loaded, a real Player, a
// real seeded house with a chapel, clicks through the real dispatcher (the harness of
// construction-stash-chart.test.cjs).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const WINDCHIMES = 13214, BELLS = 13215, ORGAN = 13216;
let core, C, House, Instance;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 6964;
function ownerInChapel(t, instrument, buildingMode) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`player${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "CHAPEL", rotation: 0, furniture: { MUSICAL: instrument } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  // Recorded from here on: whatever the clicks below send.
  const sent = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendSound", (id) => { sent.push({ sound: id }); return sender; });
  t.mock.method(sender, "sendJingle", (id) => { sent.push({ jingle: id }); return sender; });
  t.mock.method(sender, "sendObjectAnimation", (object, animation) => { sent.push({ loc: object.getId(), locSeq: animation.getId() }); return sender; });
  t.mock.method(sender, "sendInterface", (id) => { sent.push({ modal: id }); return sender; });
  t.mock.method(sender, "sendChatboxInterface", (id) => { sent.push({ chatbox: id }); return sender; });
  t.mock.method(player, "sendMessage", (text) => { sent.push({ message: text }); });
  t.mock.method(player, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  return { player, sent, house: House.houseFor(player) };
}

function click(player, object, clickType) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event); // the real dispatcher: before-hooks, then House's furniture actions
  return event;
}

function drawn(house, id) {
  const found = house.furnitureObjects.find((object) => object.getId() === id);
  assert.ok(found, `instrument ${id} is drawn`);
  return found;
}

test("Play on the windchimes: the player's pose, the chimes' loc anim and synth 2225, nothing else", (t) => {
  const { player, sent, house } = ownerInChapel(t, "WINDCHIMES", false);
  const play = click(player, drawn(house, WINDCHIMES), 1);
  assert.equal(play.option, "Play");
  assert.equal(play.handled, true);
  assert.deepEqual(sent, [
    { seq: C.getSeqId("human_use_windchimes") },
    { loc: WINDCHIMES, locSeq: C.getSeqId("windchimes") },
    { sound: 2225 },
  ]);
});

test("Play on the bells: the same pose, the bells' loc anim and synth 932, nothing else", (t) => {
  const { player, sent, house } = ownerInChapel(t, "BELLS", false);
  const play = click(player, drawn(house, BELLS), 1);
  assert.equal(play.handled, true);
  assert.deepEqual(sent, [
    { seq: C.getSeqId("human_use_windchimes") },
    { loc: BELLS, locSeq: C.getSeqId("musical_bells") },
    { sound: 932 },
  ]);
});

test("Play on the organ: the organ pose and jingle 72, restarted by every click, no loc anim or synth", (t) => {
  const { player, sent, house } = ownerInChapel(t, "ORGAN", false);
  const organ = drawn(house, ORGAN);
  assert.equal(click(player, organ, 1).handled, true);
  assert.equal(click(player, organ, 1).handled, true);
  const pose = { seq: C.getSeqId("human_use_chapel_organ") };
  assert.deepEqual(sent, [pose, { jingle: 72 }, pose, { jingle: 72 }]);
});

test("building mode doesn't refuse Play (rec 2849 played in it), and Remove isn't Play's to answer", (t) => {
  const { player, sent, house } = ownerInChapel(t, "WINDCHIMES", true);
  const chimes = drawn(house, WINDCHIMES);
  assert.equal(click(player, chimes, 1).handled, true);
  assert.deepEqual(sent.map((entry) => entry.sound ?? entry.seq ?? entry.locSeq), [
    C.getSeqId("human_use_windchimes"), C.getSeqId("windchimes"), 2225,
  ]);
  sent.length = 0;
  const remove = click(player, chimes, 5);
  assert.equal(remove.option, "Remove");
  assert.equal(sent.some((entry) => entry.sound === 2225), false, "Remove never plays the chimes");
});
