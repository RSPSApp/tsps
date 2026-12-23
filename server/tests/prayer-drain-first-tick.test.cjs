// Run after `yarn build`: node --test tests/prayer-drain-first-tick.test.cjs
// The tick a prayer is switched on (docs/prayer-drain.md, "The free tick"): free when no prayer was on before it, which is
// what 1-tick flicking uses; beside prayers already on, or in place of one, every prayer on at the end of the tick is
// charged. Every plugin loaded, a player who logged in, their clicks as client messages, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("prayer-drain-first-tick");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { PrayerHandler, PrayerData } = require("../dist/game/content/PrayerHandler");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");

const PRAYER_TAB = 541;
/** Points and the drain counter together: a point goes at 60 + 2 * prayer bonus, and nothing is worn here. */
const RESISTANCE = 60;
let core, orb;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  orb = CacheDefinitions.getComponentId("orbs:prayerbutton");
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

/** A player who logged in, level 99, in Lumbridge. */
function praying(t) {
  const name = `drains${next++}`;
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
  for (const skill of ["HITPOINTS", "DEFENCE", "PRAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  core.RegionManager.loadMapFiles(3205, 3225, true);
  player.moveTo(new core.Location(3205, 3225, 0));
  player.needsPlacement = false;
  player.getEquipment().resetItems();
  core.BonusManager.update(player);
  for (const unlock of ["piety", "rigour", "augury", "preserve"]) player.setAttribute(`prayer-unlock:${unlock}`, true);
  World.process();
  assert.equal(player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER], 0, "no prayer bonus");
  const drained = () => (99 - player.getSkillManager().getCurrentLevel(core.Skill.PRAYER)) * RESISTANCE + player.getPrayerPointDrain();
  return {
    player,
    /** One tick with these clicks in it; the drain effect charged on it. */
    tick(...clicks) {
      const before = drained();
      if (clicks.length > 0) connection.dispatch(clicks.map((click) => message(player, click)));
      World.process();
      return drained() - before;
    },
    on: () => Object.keys(DRAIN).filter((key) => PrayerHandler.isActivated(player, PrayerHandler[key])),
  };
}

const DRAIN = { THICK_SKIN: 1, RAPID_RESTORE: 1, PROTECT_FROM_MAGIC: 12, PROTECT_FROM_MISSILES: 12, PROTECT_FROM_MELEE: 12, ULTIMATE_STRENGTH: 12, STEEL_SKIN: 12 };

/** A click on a prayer in the tab, or on the quick-prayer orb. */
function message(player, click) {
  const widget = (groupId, childId) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1 });
  if (click === "ORB") return widget(orb >>> 16, orb & 0xffff);
  return widget(PRAYER_TAB, PrayerHandler.childForPrayer(PrayerHandler[click], player));
}

test("the first prayer switched on is free on its tick, and so is one switched on with it", (t) => {
  const p = praying(t);
  assert.equal(p.tick("PROTECT_FROM_MELEE"), 0);
  assert.equal(p.tick(), 12, "charged from the next tick on");
  p.tick("PROTECT_FROM_MELEE"); // off, which clears the counter
  assert.equal(p.tick("PROTECT_FROM_MAGIC", "STEEL_SKIN"), 0);
  assert.equal(p.tick(), 24);
});

test("a prayer switched on beside others is charged at once, and so are they", (t) => {
  const p = praying(t);
  p.tick("PROTECT_FROM_MELEE");
  assert.equal(p.tick("STEEL_SKIN"), 24);
  assert.equal(p.tick("THICK_SKIN"), 13, "Thick Skin replaces Steel Skin");
  assert.equal(p.tick("THICK_SKIN"), 12, "and switched off, is not charged");
});

test("switching between overhead prayers is charged on every tick", (t) => {
  const p = praying(t);
  p.tick("PROTECT_FROM_MELEE");
  let charged = 0;
  for (let i = 0; i < 6; i++) charged += p.tick(["PROTECT_FROM_MAGIC", "PROTECT_FROM_MISSILES", "PROTECT_FROM_MELEE"][i % 3]);
  assert.equal(charged, 6 * 12);
  assert.deepEqual(p.on(), ["PROTECT_FROM_MELEE"]);
});

test("clicking a cheap prayer on every tick does not stop the drain of the others", (t) => {
  const p = praying(t);
  p.tick("PROTECT_FROM_MELEE", "ULTIMATE_STRENGTH", "STEEL_SKIN");
  let charged = 0;
  for (let i = 0; i < 5; i++) charged += p.tick("RAPID_RESTORE", "RAPID_RESTORE", "RAPID_RESTORE"); // on, off, on, then off, on, off
  assert.equal(charged, 5 * 36 + 3, "Rapid Restore ends three of the five ticks on");
});

test("a 1-tick flick is free: everything off and on again within the tick", (t) => {
  const p = praying(t);
  p.tick("PROTECT_FROM_MELEE", "STEEL_SKIN");
  for (let i = 0; i < 6; i++) {
    assert.equal(p.tick("PROTECT_FROM_MELEE", "STEEL_SKIN", "PROTECT_FROM_MELEE", "STEEL_SKIN"), 0);
    assert.deepEqual(p.on(), ["PROTECT_FROM_MELEE", "STEEL_SKIN"]);
  }
  assert.equal(p.tick("STEEL_SKIN", "STEEL_SKIN"), 24, "flicking one beside another saves nothing");
});

test("the quick-prayer orb: free from none and when flicked, charged when it takes over other prayers", (t) => {
  const p = praying(t);
  p.player.getQuickPrayers().setPrayers(p.player.getQuickPrayers().getPrayers().map((_, id) => (id === PrayerHandler.PROTECT_FROM_MAGIC ? PrayerData.PROTECT_FROM_MAGIC : null)));
  assert.equal(p.tick("ORB"), 0);
  assert.equal(p.tick(), 12);
  assert.equal(p.tick("ORB", "ORB"), 0, "the usual flick: off and on");
  p.tick("ORB"); // off
  p.tick("STEEL_SKIN");
  assert.equal(p.tick("ORB"), 12, "Steel Skin goes off, Protect from Magic comes on");
  assert.deepEqual(p.on(), ["PROTECT_FROM_MAGIC"]);
  assert.equal(p.player.getQuickPrayers().isEnabled?.() ?? p.player.getQuickPrayers().enabled, true);
});
