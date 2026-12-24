// Run after `yarn build`: node --test tests/pete-kayers-no-banking.test.cjs
//
// Pete Kayer's challenges, every plugin loaded: no bank, deposit or trade inside one, and all of them again outside.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-no-banking");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Freeze = require("../plugins/minigames/petekayer/Freeze.PeteKayer");
const Prayer = require("../plugins/minigames/petekayer/Prayer.PeteKayer");
const Combo = require("../plugins/minigames/petekayer/Combo.PeteKayer");
const Special = require("../plugins/minigames/petekayer/Special.PeteKayer");
const Gear = require("../plugins/minigames/petekayer/Gear.PeteKayer");
const Vengeance = require("../plugins/minigames/petekayer/Vengeance.PeteKayer");

const BESIDE_PETE = [3139, 3631];

let core;
let next = 6100;
const D = () => core.CacheDefinitions;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BESIDE_PETE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("nobankqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
  p.setNeedsPlacement(false);
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, inv: p.getInventory() };
}

function start(f) {
  Session.start(f.p, Common.row(Freeze.NAME), Freeze.begin);
  f.p.setNeedsPlacement(false);
}

/** What the player has and the bank holds, by item. */
const bankHas = (f, id) => { let n = 0; for (let tab = 0; tab <= 9; tab++) n += f.p.getBank(tab).getAmount(id); return n; };

test("no bank opens in a challenge, and a deposit through another way in is refused: nothing lent or own reaches the bank", async (t) => {
  const f = actor(t);
  const coal = core.ItemIdentifiers.COAL;
  f.inv.setItem(10, new core.Item(coal, 1));
  f.p.getBank(0).open();
  assert.equal(core.Bank.isOpen(f.p), true, "control: a bank opens outside");
  f.p.getPacketSender().sendInterfaceRemoval();
  start(f);
  const shark = D().getObjId("br_shark");
  assert.equal(f.inv.getAmount(shark) > 0, true);
  f.p.getBank(0).open();
  assert.equal(core.Bank.isOpen(f.p), false, "the bank stays shut");
  assert.equal(core.PluginManager.emitCanBank(f.p, "open"), false);
  assert.equal(core.PluginManager.emitCanBank(f.p, "deposit-box"), false, "deposit boxes and other remote deposits ask the same");
  const before = f.inv.getAmount(shark);
  core.Bank.deposit(f.p, shark, f.inv.getSlotForItemId(shark), 5, false);
  core.Bank.depositItems(f.p, f.p.getEquipment(), false);
  assert.deepEqual([f.inv.getAmount(shark), bankHas(f, shark), f.p.getEquipment().getValidItems().length > 0], [before, 0, true], "no deposit takes a lent item");
  Session.end(f.p);
  assert.equal(core.PluginManager.emitCanBank(f.p, "open"), null, "outside again, nothing refuses");
  assert.equal(f.inv.getAmount(coal), 1, "their own thing is back");
});

test("no trade to or from a challenge, in any of them", async (t) => {
  for (const [name, row, begin] of [["Prayer Protection", Prayer.NAME, Prayer.begin], ["Power of Freezes", Freeze.NAME, Freeze.begin], ["Combo Eating", Combo.NAME, Combo.begin],
    ["Special Attacks", Special.NAME, Special.begin], ["Gear Switching", Gear.NAME, Gear.begin], ["Taste Vengeance", Vengeance.NAME, Vengeance.begin]]) {
    const inside = actor(t), outside = actor(t);
    const own = actor(t);
    Session.start(inside.p, Common.row(row), begin);
    for (const f of [inside, outside, own]) {
      f.p.getTrading().request_delay.finished = () => true;
    }
    inside.p.getTrading().requestTrade(outside.p);
    outside.p.getTrading().requestTrade(inside.p);
    assert.deepEqual([inside, outside].map((f) => f.p.getTrading().getState()), [0, 0], `${name}: no request either way`);
    assert.equal(core.PluginManager.emitCanTrade(inside.p, outside.p), false, name);
    assert.equal(core.PluginManager.emitCanTrade(outside.p, inside.p), false, name);
    assert.equal(core.PluginManager.emitCanTrade(outside.p, own.p), null, `${name}: others trade as before`);
    Session.end(inside.p);
    assert.equal(core.PluginManager.emitCanTrade(inside.p, outside.p), null, `${name}: after the challenge`);
  }
});

test("no duel challenge reaches into a challenge or out of it", async (t) => {
  const UnrankedDuel = require("../plugins/minigames/duelarena/UnrankedDuel.DuelArena");
  const inside = actor(t), outside = actor(t);
  start(inside);
  const heard = [];
  for (const f of [inside, outside]) {
    const sender = f.p.getPacketSender();
    for (const method of ["sendTypedMessage", "sendMessage", "sendRequestMessage", "sendMultiChatboxPrompt"]) {
      if (typeof sender[method] === "function") { const orig = sender[method].bind(sender); sender[method] = (...a) => { heard.push(method); return orig(...a); }; }
    }
  }
  UnrankedDuel.challenge(outside.p, inside.p);
  UnrankedDuel.challenge(inside.p, outside.p);
  assert.deepEqual(heard, [], "nobody is asked or told anything");
  assert.equal(outside.p.getDialogueManager().getCurrent() == null, true);
});
