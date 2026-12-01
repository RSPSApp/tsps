// Run after `yarn build`: node --test tests/construction-wall-chart-study.test.cjs
//
// #6966: the study's alchemical, astronomical and infernal wall charts (poh_wallchart_1-3, 13662-13664)
// offer Study. rsprox.net rec 2804 (rev 229) clicks Study on all three (ticks 6353, 6406, 6444): each
// answers with the player's human_study_ready (3653) and nothing else, no game message, sound or
// interface. The same player also used Remove on them, so those clicks were most likely made in
// building mode; Study answers the same either way here. Real engine: every plugin loaded, a real
// Player, a real seeded house with a study (the harness of construction-stash-chart.test.cjs).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const CHARTS = { ALCHEMICAL_CHART: 13662, ASTRONOMICAL_CHART: 13663, INFERNAL_CHART: 13664 };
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

let nextIndex = 6966;
function ownerInHouse(t, furniture, buildingMode) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`studier${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "STUDY", rotation: 0, furniture };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  // Recorded from here on: whatever the clicks below send.
  const sent = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendInterface", (id) => { sent.push({ modal: id }); return sender; });
  t.mock.method(sender, "sendChatboxInterface", (id) => { sent.push({ chatbox: id }); return sender; });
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

function drawnChart(house, id) {
  const charts = house.furnitureObjects.filter((drawn) => drawn.getId() === id);
  assert.ok(charts.length > 0, `chart ${id} is drawn`);
  return charts[0];
}

for (const [key, id] of Object.entries(CHARTS)) {
  test(`Study on the built ${key.toLowerCase().replace("_", " ")} plays human_study_ready and sends nothing else`, (t) => {
    const { player, sent, house } = ownerInHouse(t, { WALL_CHART: key }, false);
    const study = click(player, drawnChart(house, id), 1);
    assert.equal(study.option, "Study");
    assert.equal(study.handled, true);
    assert.deepEqual(sent, [{ seq: C.getSeqId("human_study_ready") }]);
  });
}

test("in building mode Study still plays the animation, and Remove is not the chart's to answer", (t) => {
  const { player, sent, house } = ownerInHouse(t, { WALL_CHART: "ALCHEMICAL_CHART" }, true);
  const chart = drawnChart(house, CHARTS.ALCHEMICAL_CHART);
  const study = click(player, chart, 1);
  assert.equal(study.handled, true);
  assert.deepEqual(sent, [{ seq: C.getSeqId("human_study_ready") }]);
  sent.length = 0;
  const remove = click(player, chart, 5);
  assert.equal(remove.option, "Remove");
  assert.equal(sent.some((entry) => entry.seq === C.getSeqId("human_study_ready")), false, "Remove never studies the chart");
});
