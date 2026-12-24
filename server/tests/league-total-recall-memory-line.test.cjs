// Run after `yarn build`: node --test tests/league-total-recall-memory-line.test.cjs
// Raging Echoes' Total Recall: Save-memory says "Your Crystal of echoes stores a memory of your saved memory from <area>." with the
// region table's area name (rsprox, 659 lines over the Raging Echoes recordings, e.g. 1756 tick 288 Misthalin, 1836 Fremennik Province).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9590;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const data = require("../plugins/modes/data/league-relics.json");
const Unlock = require("../plugins/modes/leaguerelics/Unlock.LeagueRelics");

function holder(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("recall" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setProfile("league"); p.setAttribute("league:type", 5);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  const messages = [];
  p.sendMessage = (m) => { messages.push(m); };
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  PM.emitCustomEvent("league:award-task", { player: p, id: "recall", points: 1_000_000, name: "recall" });
  data.leagues["5"].tiers.forEach((tier, ti) => tier.relics.forEach((relic, si) => {
    if (relic.key === "total-recall") assert.equal(Unlock.unlock(p, ti, si + 1, { bankOpen: true }), true);
  }));
  return { p, messages };
}
const click = (p, option) => {
  const slot = p.getInventory().getItems().findIndex((item) => item && core.ItemDefinition.forId(item.getId()).getName() === "Crystal of Echoes");
  assert.ok(slot >= 0, "the relic handed out the crystal");
  const item = p.getInventory().getItems()[slot];
  PM.emitItemAction({ player: p, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, item, itemId: item.getId(), slot, clickType: 1, option, handled: false });
};

test("Save-memory names the area the memory is of, as recorded", (t) => {
  const { p, messages } = holder(t);
  click(p, "Save-memory");
  assert.equal(messages.at(-1), "Your Crystal of echoes stores a memory of your saved memory from <col=ff0000>Misthalin</col>.");
  p.setAttribute("league:areas", [1, 2, 3, 4, 5, 6, 7, 8, 11, 20, 21]);
  p.moveTo(new core.Location(2661, 3657, 0)); p.needsPlacement = false;
  click(p, "Save-memory");
  assert.equal(messages.at(-1), "Your Crystal of echoes stores a memory of your saved memory from <col=ff0000>Fremennik Province</col>.");
});

test("Check-memories says the saved tile's area, as recorded; a refused save says the recorded line", (t) => {
  const { p, messages } = holder(t);
  click(p, "Save-memory");
  p.setAttribute("league:areas", [1, 2, 3, 4, 5, 6, 7, 8, 11, 20, 21]);
  p.moveTo(new core.Location(2661, 3657, 0)); p.needsPlacement = false;
  click(p, "Check-memories");
  assert.equal(messages.at(-1), "You have a memory of teleporting from Misthalin stored in your Crystal of echoes.", "the saved tile's area, not where the player stands");
  p.getPrivateArea = () => ({});
  click(p, "Save-memory");
  assert.equal(messages.at(-1), "You are unable to store this location.");
});
