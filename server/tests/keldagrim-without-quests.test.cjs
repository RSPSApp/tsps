// Run after `yarn build`: node --test tests/keldagrim-without-quests.test.cjs
//
// Keldagrim on a world with the Quests plugin switched off: the plugin still loads and attaches the tasks in its
// deferred pass, and the entrance cave's passages work.
// Its own process, because the plugin switches are read once when the plugins load.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");

let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const switches = PM.loadPluginSwitches;
  PM.loadPluginSwitches = function (settings) {
    const out = switches.call(this, settings);
    out.switches.set("quests", false);
    return out;
  };
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    PM.loadPluginSwitches = switches;
  }
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("without the quests Keldagrim loads and attaches the tasks", () => {
  assert.equal(PM.loadedPlugins.includes("Quests"), false, "the quests are off");
  assert.equal(PM.loadedPlugins.includes("Keldagrim"), true);
  const variants = PM.npcDialogueVariantHooks.filter((hook) => hook.pluginName === "Keldagrim");
  assert.equal(variants.length, 2, "the ferrymen's and the tasks' variant hooks");
});

test("without the quests the entrance cave's tunnel and passages still take the player through", () => {
  let index = 9400;
  for (const [id, [x, y, z], to] of [
    [core.ObjectIdentifiers.TUNNEL_10, [2771, 10161, 0], [2730, 3713, 0]],
    [core.ObjectIdentifiers.CAVE_ENTRANCE_29, [2781, 10161, 0], [2838, 10124, 0]],
    [core.ObjectIdentifiers.ENTRANCE_8, [2838, 10123, 0], [2780, 10161, 0]],
  ]) {
    const object = MapObjects.get(id, new core.Location(x, y, z), null);
    assert.ok(object, `loc ${id} at ${x},${y}`);
    const definition = object.getDefinition();
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    player.setIndex(index++);
    player.setUsername(`keldnoquest${index}`);
    player.setRegistered(true);
    player.setAttribute("bot-skip-persistence", true);
    player.setLocation(new core.Location(x, y - 1, z));
    player.needsPlacement = false;
    const option = definition.getInteractions()[0];
    const event = { player, object, definition, objectId: id, clickType: 1, option: option.toLowerCase(),
      location: { x, y, z }, sourceLocation: { x, y: y - 1, z }, handled: false };
    PM.emitObjectInteraction(event);
    for (let i = 0; i < 8; i++) core.TaskManager.process();
    const at = player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], to, `${definition.getName()} ${option}`);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  }
});
