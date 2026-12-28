// Run after `yarn build`: node --test tests/morrigans-javelin-bleed.test.cjs
// Whoever Morrigan's javelin's special, Phantom Strike, makes bleed is told so with each damage (Wiki: Morrigan's javelin).
// Every plugin loaded, two players who logged in, their clicks as client messages, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("morrigans-javelin-bleed");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");

const WILDERNESS = [3100, 3580];
const STARTS = "You start to bleed as a result of the javelin strike.";
const CONTINUES = "You continue to bleed as a result of the javelin strike.";
let core, I, specialOrb;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  specialOrb = CacheDefinitions.getComponentId("orbs:specbutton");
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

function enter(t, [x, y]) {
  const name = `throws${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player }); // no game mode to choose, on a world without the tutorial
  player.setAttribute("tutorial-island:progress", 1000);
  // Defence stays at 1 for both: most throws hit, and their combat levels may fight here.
  for (const skill of ["ATTACK", "STRENGTH", "HITPOINTS", "RANGED"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  return { connection, player, lines };
}

test("a Phantom Strike's target is told of the bleed as it starts and with each later damage", (t) => {
  const [x, y] = WILDERNESS;
  const thrower = enter(t, [x, y]);
  const victim = enter(t, [x + 3, y]);
  const javelins = I.MORRIGANS_JAVELIN;
  thrower.player.getInventory().adds(javelins, 50);
  World.process();
  thrower.connection.dispatch([{ type: "inventory_action", slot: 0, itemId: javelins, widgetId: core.Inventory.INTERFACE_ID, option: "Wield" }]);
  World.process();
  /** The special attack orb, one Attack click, and the ticks until the next throw. */
  const strike = () => {
    victim.player.setHitpoints(99);
    thrower.player.setSpecialPercentage(100);
    const orb = { type: "widget_action", widgetId: specialOrb, groupId: specialOrb >>> 16, childId: specialOrb & 0xffff, buttonNum: 1 };
    thrower.connection.dispatch([orb, { type: "player_option", index: victim.player.getIndex(), option: 1 }]);
    for (let tick = 0; tick < 3; tick++) World.process();
    assert.ok(thrower.player.getSpecialPercentage() < 100, "the special was used");
    thrower.player.getCombat().reset(); // one throw a click
    for (let tick = 0; tick < 12; tick++) World.process();
  };
  const bleeds = [];
  for (let i = 0; i < 12; i++) {
    victim.lines.length = 0;
    strike();
    bleeds.push(victim.lines.filter((line) => /bleed/.test(line)));
  }
  for (const lines of bleeds) assert.deepEqual(lines, lines.map((_, i) => (i === 0 ? STARTS : CONTINUES)));
  assert.ok(bleeds.some((lines) => lines.length >= 2), "one hit hard enough to bleed twice");
  assert.ok(!thrower.lines.some((line) => /bleed/.test(line)), "the thrower is not told");
});
