// Run after `yarn build`: node --test tests/shilo-cart.test.cjs
//
// Shilo Village's carts, Pay-fare, clicked with the client's own packets on the cart and on its driver.
// The order is live's, from 13 rides on normal worlds (rsprox.com; listed in ShiloCart.plugin.js): the fare line
// and the fade out, the landing two ticks later, then the "tired" line and the fade in, the overlay closed two
// ticks on. Live holds the fade in until the client's map has loaded, for at least two ticks (2 in eight rides,
// 3 in four, 5 in one). This server isn't told when the map has loaded, so the two ticks tested here are live's
// minimum, not a fixed live timing.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./shilo-village-harness.cjs");

const COMPLETE = 15;
const FADE_SCRIPT = 948;
/** Pay-fare is the third option of the carts and of their drivers. */
const PAY_FARE = 3;
const TIRED = "You feel tired from the journey, but at least you didn't have to walk all that distance.";
/** Each cart: its loc and tile in the map, where the player stands, the driver and their spawn, and the landing. */
const CARTS = [
  { loc: 2230, tile: [2777, 3211], from: [2777, 3214], driver: "Hajedy", npc: 5356, spawn: [2779, 3211], to: [2834, 2951] },
  { loc: 2265, tile: [2831, 2952], from: [2834, 2951], driver: "Vigroy", npc: 5357, spawn: [2834, 2954], to: [2776, 3214] },
];

before(() => h.setup([[2777, 3211], [2831, 2952]]));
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
const fareLine = (cart) => `You pay 200 coins to ${cart.driver}.`;

const clickCart = (f, cart) => f.connection.dispatch([
  { type: "object_option", id: cart.loc, x: cart.tile[0], y: cart.tile[1], clickType: PAY_FARE },
]);
const clickDriver = (f, cart) => {
  f.driver ??= h.spawn(f, cart.npc, cart.spawn);
  return f.connection.dispatch([{ type: "npc_option", index: f.driver.getIndex(), clickType: PAY_FARE }]);
};

/** A player who has just been placed is busy for a moment, and a click then is ignored. */
function settle(f) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
}

/** Plays until `done`, for at most 12 ticks (the walk up to the cart or driver and what follows it). */
function until(f, done, what) {
  for (let i = 0; i < 12; i++) {
    if (done()) return;
    h.tick(f);
  }
  assert.ok(done(), `${what} within 12 ticks`);
}

/** Clicks Pay-fare and plays up to the fare line: the tick it was sent on. */
async function pay(f, cart, click = clickCart) {
  settle(f);
  await click(f, cart);
  until(f, () => line(f, fareLine(cart)), "the fare line");
  return line(f, fareLine(cart)).tick;
}

for (const cart of CARTS) {
  for (const [what, click] of [["cart", clickCart], ["driver", clickDriver]]) {
    test(`Pay-fare on ${cart.driver}'s ${what}: the fare and the fade out, the landing at +2, the line and the fade in at +4 (live's minimum), closed at +6`, async (t) => {
      assert.ok(h.core.MapObjects.get(cart.loc, new h.core.Location(...cart.tile, 0), null), "the cart's tile is the map's");
      const f = rider(t, cart);
      const start = await pay(f, cart, click);
      let landed = null;
      while (f.tick < start + 9) {
        h.tick(f);
        if (landed === null && h.at(f).join() === cart.to.join()) landed = f.tick;
      }
      assert.equal(f.coins(), 300);
      assert.equal(line(f, fareLine(cart)).type, h.core.ChatType.SPAM);
      const tired = line(f, TIRED);
      assert.equal(tired?.type, h.core.ChatType.SPAM);
      assert.equal(landed - start, 2);
      assert.equal(tired.tick - start, 4);
      assert.deepEqual(fades(f).map((s) => [s.tick - start, s.args]), [[0, [0, 255, 0, 0, 50]], [4, [0, 0, 0, 255, 50]]]);
      assert.deepEqual(f.closed.map((tick) => tick - start), [6]);
    });
  }

  test(`a second click on ${cart.driver}'s cart on the way does not charge again`, async (t) => {
    const f = rider(t, cart);
    await pay(f, cart);
    assert.notDeepEqual(h.at(f), cart.to);
    await clickCart(f, cart);
    h.ticks(f, 10);
    assert.equal(f.coins(), 300);
    assert.deepEqual(h.at(f), cart.to);
    assert.equal(f.messages.filter((m) => m.text === fareLine(cart)).length, 1);
  });

  test(`${cart.driver}'s cart: no ride and no charge without 200 coins, or before the quest is done`, async (t) => {
    const early = rider(t, cart, { stage: 14 });
    settle(early);
    await clickCart(early, cart);
    until(early, () => line(early, "You must complete Shilo Village before using the cart service."), "the refusal");
    h.ticks(early, 8);
    assert.equal(early.coins(), 500);
    assert.notDeepEqual(h.at(early), cart.to);
    assert.equal(fades(early).length, 0);

    const poor = rider(t, cart, { coins: 199 });
    settle(poor);
    await clickCart(poor, cart);
    h.ticks(poor, 12);
    assert.equal(poor.coins(), 199);
    assert.notDeepEqual(h.at(poor), cart.to);
    assert.equal(fades(poor).length, 0);
    // One coin more, and the same click rides.
    poor.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, 1), false);
    await pay(poor, cart);
    assert.equal(poor.coins(), 0);
  });
}

test("the arrival is announced once, with the landing; a logout on the way still lands the player and announces it", async (t) => {
  const [cart] = CARTS;
  const arrivals = [];
  const emit = h.PM.emitCustomEvent;
  let current;
  t.mock.method(h.PM, "emitCustomEvent", (name, payload) => {
    if (name === "shilo-cart:arrived") arrivals.push({ player: payload.player, tick: current.tick });
    return emit.call(h.PM, name, payload);
  });

  const whole = current = rider(t, cart);
  const start = await pay(whole, cart);
  h.ticks(whole, 8);
  assert.deepEqual(arrivals.map((a) => a.tick - start), [2]);

  // Where a logout leaves the player is this server's choice: no public recording shows one.
  arrivals.length = 0;
  const leaver = current = rider(t, cart);
  await pay(leaver, cart);
  assert.notDeepEqual(h.at(leaver), cart.to);
  t.mock.method(leaver.player, "isLoggingOut", () => true); // as it is while the logout hooks run
  h.PM.emitPlayerLogout({ player: leaver.player, username: leaver.player.getUsername() });
  assert.deepEqual(h.at(leaver), cart.to);
  assert.equal(arrivals.length, 1);
});
