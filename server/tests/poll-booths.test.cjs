// Run after `yarn build`: node --test tests/poll-booths.test.cjs
//
// Use on a poll booth opens the poll window (ballot, 928) with an empty Poll History, and its Close
// closes it (docs/poll-booths.md). Real plugins, player and map; clicks go through the packet
// listener and the native widget_action packet.
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

const BALLOT = 928;
const FLOATER = (161 << 16) | 18;
const POLL_ACCESS_LOCATION = 10066;
const POLL_PLAYER_SHOULD_VOTE = 4337;
const BOOTHS = [8720, 26813, 26814, 26815, 26816, 26817, 26818];
const TUTORIAL_BOOTH = { id: 26815, x: 3119, y: 3121, z: 0 };

let core;
let playerIndex = 1950;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadPluginSwitches = () => ({ switches: new Map() });
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  ObjectDefinition.init();
});

after(() => setImmediate(() => process.exit()));

function createPlayer(t, x = 3092, y = 3487) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(playerIndex++);
  player.setUsername(`poll-booths-${playerIndex}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(x, y, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const sent = [];
  const sender = player.getPacketSender();
  for (const name of ["sendVarbit", "sendSubInterface", "sendClientScript", "sendMessage"]) {
    const original = sender[name];
    t.mock.method(sender, name, function (...args) { sent.push([name, ...args]); return original.apply(this, args); });
  }
  t.after(() => player.setRegistered(false));
  return { player, connection, sent };
}

/** Use as ObjectActionPacketListener reports it: the definition is the form this player sees. */
function use(player, { id, x, y, z }) {
  const location = new core.Location(x, y, z);
  const definition = ObjectDefinition.forPlayer(id, player);
  assert.equal(definition?.getName(), "Poll booth");
  assert.equal(definition.getInteractions()[0], "Use");
  return PluginManager.emitObjectInteraction({
    player, object: new core.GameObject(id, location, 10, 0, null), objectId: id, clickType: 1,
    definition, location: { x, y, z }, handled: false,
  });
}

function openedWindow() {
  return [
    ["sendVarbit", POLL_ACCESS_LOCATION, 1],
    ["sendSubInterface", FLOATER, BALLOT, 1],
    ["sendClientScript", 8324],
  ];
}

function builtHistory() {
  return [["sendClientScript", 8325, new Date().getUTCFullYear(), 0, [], [], [], []]];
}

test("every colour of booth, in both its forms, opens the poll window on an empty history", (t) => {
  for (const id of BOOTHS) {
    for (const shouldVote of [0, 1]) {
      const { player, sent } = createPlayer(t);
      player.getPacketSender().sendVarbit(POLL_PLAYER_SHOULD_VOTE, shouldVote);
      sent.length = 0;
      assert.equal(use(player, { id, x: 3092, y: 3488, z: 0 }), true, `booth ${id}, varbit ${shouldVote}`);
      assert.deepEqual(sent.splice(0), openedWindow(), `booth ${id}, varbit ${shouldVote}`);
      core.TaskManager.process();
      assert.deepEqual(sent, builtHistory(), "the history a tick later");
    }
  }
});

test("the window's Close button closes it, and the booth opens it again", async (t) => {
  const { player, connection } = createPlayer(t);
  const close = core.CacheDefinitions.getComponentId("ballot:close");
  const isOpen = () => player.getPacketSender().isSubInterfaceOpen(BALLOT);
  const booth = { id: 8720, x: 3092, y: 3488, z: 0 };
  use(player, booth);
  assert.equal(isOpen(), true);
  await connection.dispatch([{
    type: "widget_action", widgetId: close, groupId: close >>> 16, childId: close & 0xffff, slot: -1, buttonNum: 1,
  }]);
  connection.processTurnPackets();
  assert.equal(isOpen(), false);
  use(player, booth);
  assert.equal(isOpen(), true);
});

test("the account tab's poll buttons open the same window, once", async (t) => {
  for (const [name, id, from, atOnce] of [
    ["poll_button", 61, 2, false], ["poll_button_broadcasts", 60, 3, false], ["poll_archive_button", 67, 2, true],
  ]) {
    const widgetId = core.CacheDefinitions.getComponentId(`account:${name}`);
    assert.equal(widgetId, (109 << 16) | id, name);
    const { connection, sent } = createPlayer(t);
    const click = async () => {
      sent.length = 0;
      await connection.dispatch([{ type: "widget_action", widgetId, groupId: 109, childId: id, slot: -1, buttonNum: 1 }]);
      connection.processTurnPackets();
      return sent.splice(0);
    };
    const window = openedWindow();
    window[0][2] = from;
    assert.deepEqual(await click(), atOnce ? [...window, ...builtHistory()] : window, name);
    core.TaskManager.process();
    assert.deepEqual(sent, atOnce ? [] : builtHistory(), `${name}: the history`);
    assert.deepEqual(await click(), [["sendMessage", "The Poll menu is already open."]], `${name}: a second click`);
  }
});

test("a window closed before its history comes gets none", async (t) => {
  const { player, sent } = createPlayer(t);
  use(player, { id: 8720, x: 3092, y: 3488, z: 0 });
  player.getPacketSender().closeSubInterface(FLOATER);
  core.TaskManager.process();
  assert.ok(!sent.some(([name, script]) => name === "sendClientScript" && script === 8325));
});

test("Tutorial Island's booth does nothing before its step, then opens the window after its three boxes, each time", (t) => {
  const { objects } = require("../plugins/areas/data/tutorial-island.json");
  assert.equal(objects.pollBooth, TUTORIAL_BOOTH.id);
  const { player, sent } = createPlayer(t, 3119, 3120);
  const opened = () => sent.filter(([name, id]) => (name === "sendSubInterface" && id === FLOATER)
    || (name === "sendVarbit" && id === POLL_ACCESS_LOCATION) || (name === "sendClientScript" && [8324, 8325].includes(id)));
  player.setAttribute("tutorial-island:progress", 1);
  assert.equal(use(player, TUTORIAL_BOOTH), true, "the island answers");
  assert.equal(player.getDialogueManager().isActive(), false);
  assert.deepEqual(opened(), []);
  player.setAttribute("tutorial-island:progress", 520);
  for (const visit of ["first", "second"]) {
    sent.length = 0;
    assert.equal(use(player, TUTORIAL_BOOTH), true);
    for (let box = 0; box < 3; box++) {
      assert.equal(player.getDialogueManager().isActive(), true, `${visit} visit, box ${box + 1}`);
      assert.deepEqual(opened(), [], `${visit} visit: not before the last box is continued`);
      player.getDialogueManager().advance();
    }
    assert.equal(player.getAttribute("tutorial-island:progress"), 525);
    assert.deepEqual(opened(), openedWindow(), `${visit} visit`);
    assert.equal(player.getPacketSender().isSubInterfaceOpen(BALLOT), true);
    player.getPacketSender().closeSubInterface(FLOATER);
  }
});
