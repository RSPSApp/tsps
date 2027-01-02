// Ways past the Bank PIN into the bond windows. From server after yarn build: node --test tests/bonds-reader.test.cjs
// Real plugins, cache and ClientConnection; every click is the client's own bytes.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const TRADEABLE = 13190, UNTRADEABLE = 13192, COINS = 995, LOBSTER = 379;
const MAIN = 861, POUCH = 863, CONVERT = 862, KEYPAD = 213, BUSY = 12393, PIN = 1739;
const DAY = 24 * 60 * 60 * 1000, FULL = 0x7fffffff;
let Common;
before(async () => {
  await h.setup([[3222, 3218]]);
  Common = require("../plugins/interface/bankpin/Common.BankPin");
});
after(() => h.teardown());

const u8 = (v) => (v & 255).toString(16).padStart(2, "0"), be = (v) => u8(v >> 8) + u8(v), int = (v) => (v >>> 0).toString(16).padStart(8, "0");
const le = (v) => u8(v) + u8(v >> 8), leAdd = (v) => u8(v + 128) + u8(v >> 8), beAdd = (v) => u8(v >> 8) + u8(v + 128);
const OPS = { 1: 23, 2: 25, 3: 31, 4: 63, 10: 84 };
const button = (group, child, slot = 0xffff, item = 0xffff, op = 1) => u8(OPS[op]) + int((group << 16) | child) + be(slot) + be(item);
const option = (slot, item, name) => button(149, 0, slot, item, { Redeem: 2, Convert: 3, Deposit: 4 }[name]);
const drag = (from, to) => `f2${be(from)}${be(to)}`;
const amount = (n) => `c0${int(n)}`;
const choose = (n) => `3e${u8(n >> 8)}${u8(n + 128)}${int((219 << 16) | 1)}`;
const walk = (x, y) => `10${beAdd(y)}00${beAdd(x)}${leAdd(0)}`, object = (id, x, y) => `60${leAdd(x)}${le(y)}00${beAdd(id)}`;
const CLOSE = "37", ALL_SETTINGS = button(116, 32), KEPT_ON_DEATH = button(387, 5), EQUIPMENT_STATS = button(387, 1);
const ACCOUNT = button(109, 37), SETTINGS = button(116, 33), VIEW = button(MAIN, 8), BACK = button(POUCH, 2);
const IN = button(POUCH, 12), OUT = button(POUCH, 11), X = button(POUCH, 19), CONVERT_BUTTON = button(POUCH, 23);

/** Queues the clicks for one turn, then plays it. */
async function click(f, ...hex) {
  for (const one of hex) await f.connection.dispatch(decodeClientPackets(Buffer.from(one, "hex")));
  h.tick(f);
}

function actor(t, { pack = [], pouch = [0, 0], pin = false } = {}) {
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  f.sender = f.player.getPacketSender();
  f.pack = f.player.getInventory();
  pack.forEach((item, slot) => { if (item) f.pack.setItem(slot, new h.core.Item(...[].concat(item))); });
  f.player.setAttribute("bonds:pouch-tradeable", pouch[0]);
  f.player.setAttribute("bonds:pouch-untradeable", pouch[1]);
  if (pin) Common.set(f.player, "hash", Common.hash(f.player, String(PIN)));
  h.tick(f); // placed: the worn items tab drops the clicks of the first tick
  return f;
}
const ids = (f, length = 4) => f.pack.getItems().slice(0, length).map((item) => item.getId());
const days = (f) => Math.max(0, Math.round(((f.player.getAttribute("bond-membership-expiry") ?? 0) - Date.now()) / DAY));
/** What must not get lost: [tradeable, untradeable] in the pack, the same in the pouch, membership days, coins in pack and bank. */
const wealth = (f) => [
  f.pack.getAmount(TRADEABLE), f.pack.getAmount(UNTRADEABLE),
  f.player.getAttribute("bonds:pouch-tradeable"), f.player.getAttribute("bonds:pouch-untradeable"),
  days(f), f.pack.getAmount(COINS) + f.player.getBank(0).getAmount(COINS),
];
const said = (f) => f.messages.map(({ text }) => text);
const fee = () => Math.floor(h.core.ItemDefinition.forId(TRADEABLE).getGrandExchangeValue() / 10);
const give = (giver, target, slot) => h.PM.emitItemOnPlayer({ player: giver.player, target: target.player, targetIndex: target.player.getIndex(),
  interfaceId: 3214, item: giver.pack.getItems()[slot], itemId: giver.pack.getItems()[slot].getId(), slot, handled: false });

test("with a PIN not yet entered, no click opens the pouch or takes a bond out of it", async (t) => {
  for (const [name, one] of Object.entries({ "View Your Bonds": VIEW, "the pouch's Back": BACK, "take a bond out": OUT })) {
    const f = actor(t, { pouch: [1, 1], pin: true }), before = wealth(f);
    await click(f, one);
    assert.deepEqual([name, [MAIN, POUCH].includes(f.player.getInterfaceId()), wealth(f)], [name, false, before]);
  }
});

test("Convert behind the PIN asks nothing when its bond went into the pouch under the keypad", async (t) => {
  const f = actor(t, { pack: [UNTRADEABLE, [COINS, fee()]], pin: true });
  await click(f, option(0, UNTRADEABLE, "Convert"));
  await click(f, option(0, UNTRADEABLE, "Deposit"));
  assert.deepEqual([f.player.getInterfaceId(), wealth(f).slice(0, 4)], [KEYPAD, [0, 0, 0, 1]]);
  await click(f, amount(PIN));
  h.ticks(f, 2);
  assert.ok(!f.sender.getOpenSubInterfaces().some(({ groupId }) => groupId === CONVERT), "a dialog with nothing to convert");
  assert.equal(said(f).at(-1), "You don't have any untradeable bonds in your inventory to convert.");
});
