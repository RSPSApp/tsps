// Run after `yarn build`: node --test tests/shilo-cart.test.cjs
//
// Shilo Village's carts, Pay-fare, as normal-world recordings on rsprox.com play it (f673928b t2563-2569,
// 02057ab8 t9251-9257, 189a3dd8 t3532-3538, face14df t3336-3342): the fare line and the fade out, the landing two
// ticks later, the "tired" line and the fade in two ticks after that, the overlay closed two ticks on.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./shilo-village-harness.cjs");

const COMPLETE = 15;
const FADE_SCRIPT = 948;
const TIRED = "You feel tired from the journey, but at least you didn't have to walk all that distance.";
/** Each cart: its loc, its tile, where the player stands, the driver and the landing. */
const CARTS = [
  { loc: 2230, tile: [2777, 3211], from: [2777, 3214], driver: "Hajedy", npc: 5356, to: [2834, 2951] },
  { loc: 2265, tile: [2832, 2953], from: [2834, 2951], driver: "Vigroy", npc: 5357, to: [2776, 3214] },
];

before(() => h.setup([[2777, 3211], [2832, 2951]]));
after(() => h.teardown());

function rider(t, cart, { coins = 500, stage = COMPLETE } = {}) {
  const f = h.actor(t, { at: cart.from, stage });
  if (coins) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, coins), false);
  const sender = f.player.getPacketSender();
  f.closed = [];
  const close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid, ...rest) => { f.closed.push(f.tick); return close(uid, ...rest); };
  f.coins = () => f.player.getInventory().getAmount(h.core.ItemIdentifiers.COINS);
  return f;
}

const fades = (f) => f.calls.filter((c) => c.name === "sendSubInterface")
  .flatMap((c) => (c.args[3]?.postScripts ?? []).filter((s) => s.scriptId === FADE_SCRIPT).map((s) => ({ tick: c.tick, args: s.args })));
const line = (f, text) => f.messages.find((m) => m.text === text);

/** Pays the driver through the plugin's own handler, then plays `ticks`, noting where the player is after each. */
function pay(f, cart, ticks = 8) {
  const start = f.tick;
  const { payFareNpc } = require("../plugins/world/ShiloCart.plugin.js")._test;
  payFareNpc({ player: f.player, definition: { getName: () => cart.driver } });
  const seen = [];
  for (let i = 0; i < ticks; i++) { h.tick(f); seen.push(h.at(f).join()); }
  return { start, seen };
}

for (const cart of CARTS) {
  test(`${cart.driver}'s Pay-fare: the fare and the fade out, the landing at +2, the line and the fade in at +4, closed at +6`, (t) => {
    const f = rider(t, cart);
    const { start, seen } = pay(f, cart);
    assert.equal(f.coins(), 300);
    const paid = line(f, `You pay 200 coins to ${cart.driver}.`);
    const tired = line(f, TIRED);
    assert.equal(paid?.type, h.core.ChatType.SPAM);
    assert.equal(tired?.type, h.core.ChatType.SPAM);
    assert.equal(paid.tick, start);
    assert.equal(seen.indexOf(cart.to.join()), 1, `landed two ticks on: ${seen}`);
    assert.equal(tired.tick - start, 4);
    assert.deepEqual(fades(f).map((s) => [s.tick - start, s.args]), [[0, [0, 255, 0, 0, 50]], [4, [0, 0, 0, 255, 50]]]);
    assert.deepEqual(f.closed.map((tick) => tick - start), [6]);
  });
}

test("the cart's own Pay-fare option takes the same ride", async (t) => {
  const [cart] = CARTS;
  const f = rider(t, cart);
  await h.dispatch(f, { type: "object_option", id: cart.loc, x: cart.tile[0], y: cart.tile[1], clickType: 3 });
  h.ticks(f, 10);
  assert.deepEqual(h.at(f), cart.to);
  assert.equal(f.coins(), 300);
  assert.equal(fades(f).length, 2);
});

test("a second click on the way does not charge again", (t) => {
  const [cart] = CARTS;
  const f = rider(t, cart);
  pay(f, cart, 1);
  pay(f, cart, 8);
  assert.equal(f.coins(), 300);
  assert.deepEqual(h.at(f), cart.to);
});

test("the arrival is announced once, with the landing; a logout on the way still lands the player and announces it", (t) => {
  const [cart] = CARTS;
  const arrivals = [];
  const emit = h.PM.emitCustomEvent;
  let current;
  t.mock.method(h.PM, "emitCustomEvent", (name, payload) => {
    if (name === "shilo-cart:arrived") arrivals.push({ player: payload.player, tick: current.tick });
    return emit.call(h.PM, name, payload);
  });

  const whole = current = rider(t, cart);
  const { start } = pay(whole, cart);
  assert.deepEqual(arrivals.map((a) => a.tick - start), [2]);

  arrivals.length = 0;
  const leaver = current = rider(t, cart);
  pay(leaver, cart, 1);
  assert.deepEqual(h.at(leaver), cart.from);
  t.mock.method(leaver.player, "isLoggingOut", () => true); // as it is while the logout hooks run
  h.PM.emitPlayerLogout({ player: leaver.player, username: leaver.player.getUsername() });
  assert.deepEqual(h.at(leaver), cart.to);
  assert.equal(arrivals.length, 1);
});

test("no ride and no charge without 200 coins, or before the quest is done", (t) => {
  const [cart] = CARTS;
  for (const options of [{ coins: 199 }, { coins: 500, stage: 14 }]) {
    const f = rider(t, cart, options);
    pay(f, cart);
    assert.equal(f.coins(), options.coins);
    assert.deepEqual(h.at(f), cart.from);
    assert.equal(fades(f).length, 0);
  }
});
