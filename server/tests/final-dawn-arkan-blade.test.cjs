// Run after `yarn build`: node --test tests/final-dawn-arkan-blade.test.cjs
// The Final Dawn: only one Arkan blade may exist (OSRS Wiki), so Itzla's lost-blade branch must count a wielded or
// banked blade, not just one in the inventory; and finishing the quest needs room for both the blade and the lamp.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
let I;
let QuestRuntime;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  QuestRuntime = require("../plugins/quests/QuestRuntime");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const ITZLA = 12650;
const COND_BLADE_LOST = "W691bV";
const COND_BLADE_STORED = "gx8OJj";
const COND_INV_FULL_BLADE = "B8vwDI";
const COND_INV_SPACE_BLADE = "TIcAVX";

let next = 9100;
function player(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const index = next++;
  p.setIndex(index); p.setUsername("blade" + index); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  return p;
}
const ask = (p, stepId) => PM.emitNpcDialogueCondition({ player: p, npcId: ITZLA, stepId });

test("a carried, wielded or banked Arkan blade is not lost", (t) => {
  const carried = player(t);
  carried.getInventory().setItem(0, new core.Item(I.ARKAN_BLADE, 1));
  const wielded = player(t);
  wielded.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.ARKAN_BLADE, 1));
  const banked = player(t);
  banked.getBank(0).add(new core.Item(I.ARKAN_BLADE, 1));
  for (const [name, p] of [["carried", carried], ["wielded", wielded], ["banked", banked]]) {
    assert.equal(ask(p, COND_BLADE_LOST), false, `${name}: not lost`);
    assert.equal(ask(p, COND_BLADE_STORED), true, `${name}: stored somewhere`);
  }
  const none = player(t);
  assert.equal(ask(none, COND_BLADE_LOST), true, "no blade anywhere is lost");
  assert.equal(ask(none, COND_BLADE_STORED), false);
});

test("the finale asks for room for both the blade and the lamp", (t) => {
  const filled = (free) => {
    const p = player(t);
    const inv = p.getInventory();
    for (let slot = 0; slot < 28 - free; slot++) inv.setItem(slot, new core.Item(I.BRONZE_DAGGER, 1));
    return p;
  };
  const one = filled(1);
  assert.equal(ask(one, COND_INV_FULL_BLADE), true, "one free slot is not enough");
  assert.equal(ask(one, COND_INV_SPACE_BLADE), false);
  const two = filled(2);
  assert.equal(ask(two, COND_INV_FULL_BLADE), false, "two free slots are enough");
  assert.equal(ask(two, COND_INV_SPACE_BLADE), true);
});

const manager = () => core.ItemOnGroundManager;
const droppedBlades = (p) => manager().ownedBy(p.getUsername()).filter((g) => g.getItem().getId() === I.ARKAN_BLADE);
function finished(t) {
  const p = player(t);
  QuestRuntime.questNamed("The Final Dawn").setStage(p, 68);
  return p;
}
const buy = (p) => PM.emitCustomEvent("npc-dialogue:choice", { player: p, npcId: ITZLA, option: "Yes." });

test("buying a blade back deletes the one dropped on the floor", (t) => {
  const p = finished(t);
  p.getInventory().adds(I.COINS, 250000);
  manager().registers(p, new core.Item(I.ARKAN_BLADE, 1));
  assert.equal(droppedBlades(p).length, 1, "setup: blade on the floor");
  buy(p);
  assert.equal(p.getInventory().getAmount(I.ARKAN_BLADE), 1, "new blade bought");
  assert.equal(p.getInventory().getAmount(I.COINS), 0, "coins paid");
  assert.equal(droppedBlades(p).length, 0, "dropped blade deleted");
  droppedBlades(p).forEach((g) => manager().deregister(g));
});

test("a blade still owned is not sold again", (t) => {
  const p = finished(t);
  p.getInventory().adds(I.COINS, 250000);
  p.getInventory().adds(I.ARKAN_BLADE, 1);
  buy(p);
  assert.equal(p.getInventory().getAmount(I.ARKAN_BLADE), 1);
  assert.equal(p.getInventory().getAmount(I.COINS), 250000, "no charge");
});

test("another player's dropped blade is left alone", (t) => {
  const p = finished(t);
  const other = player(t);
  p.getInventory().adds(I.COINS, 250000);
  manager().registers(other, new core.Item(I.ARKAN_BLADE, 1));
  buy(p);
  assert.equal(droppedBlades(other).length, 1);
  droppedBlades(other).forEach((g) => manager().deregister(g));
});
