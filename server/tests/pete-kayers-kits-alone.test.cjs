// Run after `yarn build`: node --test tests/pete-kayers-kits-alone.test.cjs
//
// The challenges' kits are item copies that Last Man Standing registers too. A world may run without that minigame, so
// this file loads every plugin but it.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-kits-alone");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const INVENTORY = 149;
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const load = PM.loadPluginSwitches.bind(PM);
  PM.loadPluginSwitches = (...args) => {
    const result = load(...args);
    result.switches.set("lastmanstanding", false);
    return result;
  };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("the kit's brew can be drunk in a world without Last Man Standing", async (t) => {
  assert.equal(PM.loadedPlugins.includes("LastManStanding"), false);
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(5700);
  p.setUsername("comboalone");
  p.setRegistered(true);
  p.setLocation(new core.Location(3139, 3631, 0));
  p.setNeedsPlacement(false);
  t.after(() => p.setRegistered(false));
  const c = new ClientConnection(channel);
  c.player = p;
  const D = core.CacheDefinitions;
  const itemId = D.getObjId("br_1dosepotionofsaradomin");
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false);
  p.setHitpoints(10);
  p.getInventory().setItem(0, new core.Item(itemId, 1));
  const buttonNum = D.getItem(itemId).inventoryActions.indexOf("Drink") + 2;
  await c.dispatch([{ type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum, slot: 0, itemId }]);
  c.processTurnPackets();
  assert.equal(p.getHitpoints(), 26);
  assert.equal(p.getInventory().getItems()[0].getId(), D.getObjId("br_vial_empty"));
});

test("the kits' weapons have the real ones' specials there too", () => {
  const D = core.CacheDefinitions;
  for (const [copy, real] of [["br_ags", "ags"], ["br_granite_maul", "granite_maul_plus"], ["br_voidwaker", "voidwaker"], ["br_darkbow", "darkbow"]]) {
    const special = core.CombatSpecial.getForWeaponId(D.getObjId(copy));
    assert.equal(special != null && special === core.CombatSpecial.getForWeaponId(D.getObjId(real)), true, copy);
  }
});
