// Run after `yarn build`: node --test tests/league-scythe-blood-runes.test.cjs
// Raging Echoes and Demonic Pacts: the Scythe of vitur charges with 3 blood runes a charge, no vials
// (rsprox 227/01845 ticks 5122-5125: 2,000 runes, "Up to 666"). Real engine: the item's Charge option.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 1700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function charger(t, type, runes) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("scy" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  if (type !== null) { p.setProfile("league"); p.setAttribute("league:type", type); }
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  p.sendMessage = () => {};
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  p.getInventory().adds(core.ItemIdentifiers.SCYTHE_OF_VITUR_UNCHARGED_, 1);
  p.getInventory().adds(core.ItemIdentifiers.BLOOD_RUNE, runes);
  return p;
}
const charge = (p) => PM.emitItemAction({
  player: p, item: p.getInventory().getItems()[0], itemId: core.ItemIdentifiers.SCYTHE_OF_VITUR_UNCHARGED_,
  option: "Charge", optionName: "Charge", slot: 0, clickType: 4, handled: false,
});

for (const type of [5, 6]) {
  test(`league ${type}: Charge takes 3 blood runes a charge and no vial`, (t) => {
    const p = charger(t, type, 2000);
    charge(p);
    p.getEnteredAmountAction().execute(700);
    const scythe = p.getInventory().getItems()[0];
    assert.equal(scythe.getId(), core.ItemIdentifiers.SCYTHE_OF_VITUR);
    assert.equal(Number(scythe.getMetaValue("scythe-of-vitur-charges")), 666);
    assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.BLOOD_RUNE), 2);
  });
}

test("a main character's scythe is not charged with runes alone", (t) => {
  const p = charger(t, null, 2000);
  charge(p);
  p.getEnteredAmountAction()?.execute(100);
  assert.equal(p.getInventory().getItems()[0].getId(), core.ItemIdentifiers.SCYTHE_OF_VITUR_UNCHARGED_);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.BLOOD_RUNE), 2000);
});

test("league: without blood runes Charge says so, and runes used on the scythe do nothing", (t) => {
  const p = charger(t, 5, 0);
  const messages = [];
  p.sendMessage = (m) => { messages.push(m); };
  charge(p);
  assert.match(messages.at(-1), /^You don't appear to have any blood runes which you can use to charge your Scythe of vitur \(uncharged\)\.$/i);
  p.getInventory().adds(core.ItemIdentifiers.BLOOD_RUNE, 2000);
  const Scythe = require("../plugins/items/ScytheOfVitur.plugin");
  const [scythe, runes] = p.getInventory().getItems();
  const event = { player: p, usedItem: runes, usedWithItem: scythe, usedItemId: runes.getId(), usedWithItemId: scythe.getId(), handled: false };
  Scythe._test.chargeScythe(event);
  assert.equal(event.handled, false);
  assert.equal(p.getEnteredAmountAction() ?? null, null);
});
