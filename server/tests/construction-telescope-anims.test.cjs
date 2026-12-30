// Run after `yarn build`: node --test tests/construction-telescope-anims.test.cjs
// Observing through a POH telescope plays human_use_telescope (3649) on the player and
// poh_use_telescope (3650) on the telescope when the interaction executes, in every branch
// (rsprox 2804 rev229: above-ground clicks t2069/t2864 coincide; basement click t2943 ->
// animations t2944, underground line t2945).
// Real engine: every plugin loaded, a real Player, a real seeded house with a study.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.TSPS_CLANS_FILE = path.join(require("./helpers/isolated-plugin-runtime.cjs")("construction-telescope-anims"), "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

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

let nextIndex = 7305;
function ownerInStudy(t, plane) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`telescoper${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[plane][4][6] = { roomKey: "STUDY", rotation: 0, furniture: { TELESCOPE: "WOODEN_TELESCOPE" } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, false), true);
  const sent = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendObjectAnimation", (object, animation) => { sent.push({ locSeq: animation.getId(), loc: object?.getId() }); return sender; });
  t.mock.method(player, "sendMessage", (text) => { sent.push({ message: text }); });
  t.mock.method(player, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  return { player, sent, house: House.houseFor(player) };
}

function click(player, object, clickType) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event); // the real dispatcher: before-hooks, then name hooks
  return event;
}

const animsOf = (sent) => sent.flatMap(entry => entry.seq !== undefined ? [{ seq: entry.seq }] : entry.locSeq !== undefined ? [{ locSeq: entry.locSeq }] : []);

function telescope(t, plane) {
  const { player, sent, house } = ownerInStudy(t, plane);
  const scope = house.furnitureObjects.find((drawn) => drawn.getId() === 13656);
  assert.ok(scope, "the wooden telescope is drawn");
  return { player, sent, scope };
}

test("Observe above ground plays both telescope animations (rsprox-2804 t2069)", (t) => {
  const { player, sent, scope } = telescope(t, 1);
  const observed = click(player, scope, 1);
  assert.equal(observed.option, "Observe");
  assert.equal(observed.handled, true);
  assert.deepEqual(animsOf(sent), [
    { seq: C.getSeqId("human_use_telescope") },
    { locSeq: C.getSeqId("poh_use_telescope") },
  ]);
});

test("Observe in the basement plays both animations too (rsprox-2804 t2943)", (t) => {
  const { player, sent, scope } = telescope(t, 0);
  const observed = click(player, scope, 1);
  assert.equal(observed.handled, true);
  assert.deepEqual(animsOf(sent), [
    { seq: C.getSeqId("human_use_telescope") },
    { locSeq: C.getSeqId("poh_use_telescope") },
  ]);
});
