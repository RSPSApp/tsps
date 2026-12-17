// Run after `yarn build`: node --test tests/bank-deposit-locks-varp.test.cjs
// Opening the bank sends the player's own deposit locks in bank_locked_slots (varp 4611). The cache's
// varbits on that varp are the locks (bank_side_slot_overview, bits 0-27), "ignore locks" (bit 30)
// and the Lock-slot op (bit 31). The bank used to fill it with its unused space and set "ignore
// locks", so with a limited bank (Leagues) the client drew locks the server didn't keep, and hid
// the ones it did: Deposit inventory then silently left those slots.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Bank } = require("../dist/game/model/container/impl/Bank");

const VARP = 4611;

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9940;
/** A real player whose bank opens records the varps and varbits each bank sub-interface carries. */
function player(t, capacity) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("depositlocks" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", () => sender);
  const opened = [];
  const original = sender.sendSubInterface.bind(sender);
  t.mock.method(sender, "sendSubInterface", (target, group, type, options) => {
    if (group === Bank.MAIN_INTERFACE_ID || group === Bank.SIDE_INTERFACE_ID) opened.push(options ?? {});
    return original(target, group, type, options);
  });
  t.mock.method(Bank, "getCapacity", (who) => (who === p ? capacity : Bank.MAX_SLOTS));
  return { p, opened };
}

test("the deposit-lock varbits are the bits of varp 4611", () => {
  const bits = (name) => {
    const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(CacheDefinitions.getVarbitId(name));
    return [baseVar, startBit, endBit];
  };
  assert.equal(CacheDefinitions.getVarpId("bank_locked_slots"), VARP);
  assert.deepEqual(bits("bank_side_slot_overview"), [VARP, 0, 27]);
  assert.deepEqual(bits("bank_side_slot_ignoreinvlocks"), [VARP, 30, 30]);
  assert.deepEqual(bits("bank_side_slot_showop"), [VARP, 31, 31]);
});

test("a limited bank with slots 0 and 1 locked: the bank draws those locks, not its free space", (t) => {
  const { p, opened } = player(t, 1407);
  PM.emitCustomEvent("bank:set-deposit-locks", { player: p, locks: 0b11 });
  p.getBank(0).open();
  assert.ok(opened.length > 0, "the bank opened");
  for (const { varps, varbits } of opened) {
    assert.equal(varps[VARP], 0b11, "the locked slots, not 1410 - capacity");
    assert.equal(varbits?.[CacheDefinitions.getVarbitId("bank_side_slot_ignoreinvlocks")], undefined, "locks are not switched off");
  }
});

test("no locks and a limited bank: nothing is drawn locked", (t) => {
  const { p, opened } = player(t, 900);
  p.getBank(0).open();
  for (const { varps } of opened) assert.equal(varps[VARP], 0);
});

test("locks off and the Lock-slot op on reach the client with the locks", (t) => {
  const { p, opened } = player(t, Bank.MAX_SLOTS);
  PM.emitCustomEvent("bank:set-deposit-locks", { player: p, locks: 1 << 27 | 1, ignoreLocks: true, showLockOps: true });
  p.getBank(0).open();
  for (const { varps } of opened) assert.equal(varps[VARP] >>> 0, ((1 << 27 | 1) | 1 << 30 | 1 << 31) >>> 0);
});

test("Deposit inventory keeps the slots the bank showed locked, and banks the rest", (t) => {
  const { p, opened } = player(t, 900);
  const HERB = core.ItemIdentifiers.GRIMY_LANTADYME;
  for (let slot = 0; slot < 25; slot++) p.getInventory().setItem(slot, new core.Item(HERB, 1));
  PM.emitCustomEvent("bank:set-deposit-locks", { player: p, locks: 0b11 });
  p.getBank(0).open();
  const shown = opened[0].varps[VARP] & 0x0fffffff;
  Bank.depositItems(p, p.getInventory(), false);
  const kept = p.getInventory().getItems().flatMap((item, slot) => (item.getId() === HERB ? [slot] : []));
  assert.deepEqual(kept, [0, 1]);
  assert.deepEqual(kept, Array.from({ length: 28 }, (_, slot) => slot).filter((slot) => shown & (1 << slot)), "what stayed is what the client showed locked");
});
