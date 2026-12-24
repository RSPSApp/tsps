// Run after `yarn build`: node --test tests/animation-overrides-cast.test.cjs
// The Vengeance icon's "Animation" option reaches the packet's spell-cast hooks: with every plugin loaded it must
// open the picker and not cast.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("op 10 on Vengeance opens its animation picker without casting", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("vengpicker");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  const graphics = [];
  player.performGraphic = (graphic) => graphics.push(graphic.id);
  const { widgetId } = core.CacheDefinitions.getSpellByName("Vengeance");
  const handled = PM.emitSpellCast({ player, spellName: "Vengeance", spellWidget: widgetId, spellItemId: -1, opId: 10, handled: false });
  assert.equal(handled, true);
  assert.equal(player.getAttribute("animation-picker:category"), 4094);
  assert.deepEqual(graphics, []);
});
