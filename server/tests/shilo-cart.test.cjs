// Run after `yarn build`: node --test tests/shilo-cart.test.cjs
//
// Shilo Village's carts, Pay-fare and the talk's ride, clicked with the client's own packets on the cart and on its driver.
// Pay-fare's order is live's, from 13 rides on normal worlds (rsprox.com; listed in ShiloCart.plugin.js): the fare line
// and the fade out, the landing two ticks later, then the "tired" line and the fade in, the overlay closed two
// ticks on. Live holds the fade in until the client's map has loaded, for at least two ticks (2 in eight rides,
// 3 in four, 5 in one). This server isn't told when the map has loaded, so the two ticks tested here are live's
// minimum, not a fixed live timing.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./shilo-village-harness.cjs");

const COMPLETE = 15;
const FADE_SCRIPT = 948;
const BUSY_VARBIT = 12393;
/** toplevel's overlay_atmosphere, where the fade overlay opens. */
const FADE_SLOT = (161 << 16) | 1;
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
  sender.closeSubInterface = (uid, ...rest) => { if (uid === FADE_SLOT) f.closed.push(f.tick); return close(uid, ...rest); };
  // Kept here too: the harness leaves out a send made inside another, as `busy`'s clear is by the box's close.
  f.busy = [];
  const varbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => { if (id === BUSY_VARBIT) f.busy.push(value); return varbit(id, value, ...rest); };
  f.heads = [];
  const head = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (...args) => { f.heads.push(args); return head(...args); };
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

    // The driver's own line, as recorded on Hajedy (rsprox 227/910392 t11058).
    const refusal = `You need 200 coins to travel to ${cart.driver === "Hajedy" ? "Shilo Village" : "Brimhaven"}.`;
    const said = (f) => { const box = f.player.getDialogueManager().getCurrent(); return box instanceof h.core.NpcDialogue && [box.getNpcId(), box.getText()].join(); };
    for (const click of [clickCart, clickDriver]) {
      const poor = rider(t, cart, { coins: 199 });
      settle(poor);
      await click(poor, cart);
      until(poor, () => said(poor), "the driver's line");
      assert.equal(said(poor), `${cart.npc},${refusal}`);
      assert.deepEqual(poor.heads, [[(231 << 16) | 2, 610]]);
      h.ticks(poor, 8);
      assert.equal(poor.coins(), 199);
      assert.notDeepEqual(h.at(poor), cart.to);
      assert.equal(fades(poor).length, 0);
      // One coin more, and the same click rides.
      poor.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, 1), false);
      await pay(poor, cart, click);
      assert.equal(poor.coins(), 0);
    }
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

// Talk-to: rsprox 242/930036, Vigroy's. The Continue after "Yes please" (t5695) takes the fare, fades out and opens the
// first box without its Continue; t5698 lands with the fade in and the second box; closing that closes the overlay.
const HOP = (cart) => `You hop into the cart and the driver urges the horses on. You take a taxing journey through the jungle to ${cart.town}.`;
CARTS[0].town = "Shilo Village";
CARTS[1].town = "Brimhaven";
const FIRST_CONTINUE = (229 << 16) | 4;
const boxes = (f) => f.messages.filter((m) => m.type === h.core.ChatType.MESBOX);
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();

/** Talks to the driver (or boards the cart) and says yes: up to the player's own line, still to be continued. */
async function agree(f, cart, { board = false } = {}) {
  settle(f);
  if (board) await h.clickObject(f, cart.loc, cart.tile, 2);
  else await h.talk(f, f.driver ??= h.spawn(f, cart.npc, cart.spawn));
  await h.continueLine(f);
  await h.choose(f, `Yes please, I'd like to go to ${cart.town}.`);
  assert.equal(h.shown(f).who, "PLAYER");
}

/** Sends the Continue that starts the ride; no tick is played, so `f.tick` is the ride's first. */
async function setOff(f, cart, options) {
  await agree(f, cart, options);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 }]);
  for (let i = 0; i < 3 && !boxes(f).length; i++) h.tick(f);
  assert.equal(boxes(f)[0]?.text, HOP(cart));
  return f.tick;
}

for (const cart of CARTS) {
  for (const board of [false, true]) {
    test(`${board ? "Board" : "Talk-to"} ${cart.driver}: the fare, fade out and held box, the landing, fade in and full box at +3, all closed by its Continue`, async (t) => {
      const f = rider(t, cart, { coins: 500 });
      const start = await setOff(f, cart, { board });
      assert.equal(f.coins(), 475, "5% of 500");
      assert.equal(f.player.getPacketSender().isChatboxPauseOff(FIRST_CONTINUE), true, "no Continue on the first box");
      assert.notDeepEqual(h.at(f), cart.to);
      let landed = null;
      while (f.tick < start + 6) {
        h.tick(f);
        if (landed === null && h.at(f).join() === cart.to.join()) landed = f.tick;
      }
      assert.equal(landed - start, 3);
      assert.deepEqual(fades(f).map((s) => [s.tick - start, s.args]), [[0, [0, 255, 0, 0, 50]], [3, [0, 0, 0, 255, 50]]]);
      // The chat copy of a box stops at 200 characters, as recorded.
      assert.deepEqual(boxes(f).map((m) => [m.tick - start, m.text]), [[0, HOP(cart)], [3, `${HOP(cart)} ${TIRED}`.slice(0, 200)]]);
      assert.equal(h.shown(f).text, `${HOP(cart)} ${TIRED}`);
      assert.equal(f.messages.some((m) => m.type === h.core.ChatType.SPAM && /You pay|tired/.test(m.text)), false, "Pay-fare's lines stay its own");
      assert.deepEqual(f.closed, [], "the overlay waits for the box");
      assert.equal(f.busy.at(-1), 1);
      await h.continueLine(f);
      assert.equal(chatbox(f), -1);
      assert.equal(f.closed.length, 1);
      assert.equal(f.busy.at(-1), 0);
      h.ticks(f, 6);
      assert.deepEqual(h.at(f), cart.to);
      assert.equal(f.coins(), 475);
    });
  }
}

test("a talked ride is charged once: a second Continue, Pay-fare or another Talk-to on the way change nothing", async (t) => {
  const cart = CARTS[1];
  const f = rider(t, cart);
  await setOff(f, cart);
  await f.connection.dispatch([
    { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 },
    { type: "dialogue_continue", widgetId: FIRST_CONTINUE, childIndex: -1 },
  ]);
  await clickDriver(f, cart);
  await clickCart(f, cart);
  h.ticks(f, 8);
  assert.equal(f.coins(), 475);
  assert.deepEqual(h.at(f), cart.to);
  assert.equal(fades(f).length, 2);
  assert.equal(line(f, fareLine(cart)), undefined);
});

test("walking away from the arrival box closes the overlay too", async (t) => {
  const cart = CARTS[1];
  const f = rider(t, cart);
  await setOff(f, cart);
  h.ticks(f, 4);
  assert.deepEqual(f.closed, []);
  await f.connection.dispatch([{ type: "move", worldX: cart.to[0], worldY: cart.to[1] - 2, modifierFlags: 0 }]);
  h.ticks(f, 3);
  assert.equal(chatbox(f), -1);
  assert.equal(f.closed.length, 1);
  assert.equal(f.busy.at(-1), 0);
  assert.notDeepEqual(h.at(f), cart.to, "free to walk");
});

test("a death or a teleport on the way ends the scene where the player is; a logout lands them", async (t) => {
  const cart = CARTS[1];
  const teleported = rider(t, cart);
  await setOff(teleported, cart);
  h.tick(teleported);
  teleported.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(teleported, 6);
  assert.deepEqual(h.at(teleported), [3222, 3218]);
  assert.equal(chatbox(teleported), -1);
  assert.equal(teleported.closed.length, 1);
  assert.equal(teleported.busy.at(-1), 0);
  assert.equal(teleported.player.getMovementQueue().getMobility().canMove(), true);

  const dead = rider(t, cart);
  await setOff(dead, cart);
  dead.player.setHitpoints(0);
  h.ticks(dead, 4);
  assert.notDeepEqual(h.at(dead), cart.to);
  assert.equal(dead.closed.length, 1);
  assert.equal(boxes(dead).length, 1);

  const arrivals = [];
  const emit = h.PM.emitCustomEvent;
  t.mock.method(h.PM, "emitCustomEvent", (name, payload) => {
    if (name === "shilo-cart:arrived") arrivals.push(name);
    return emit.call(h.PM, name, payload);
  });
  const leaver = rider(t, cart);
  await setOff(leaver, cart);
  t.mock.method(leaver.player, "isLoggingOut", () => true);
  h.PM.emitPlayerLogout({ player: leaver.player, username: leaver.player.getUsername() });
  assert.deepEqual(h.at(leaver), cart.to);
  assert.equal(leaver.coins(), 475);
  assert.equal(arrivals.length, 1);
});

test("the talk is free after the elite Karamja Diary; without the fare the driver refuses and nothing moves", async (t) => {
  const cart = CARTS[1];
  const emit = h.PM.emitCustomEvent;
  let elite = true;
  t.mock.method(h.PM, "emitCustomEvent", (name, payload) => {
    const result = emit.call(h.PM, name, payload);
    if (elite && name === "diary:is-complete" && payload.diary === "karamja" && payload.tier === "elite") payload.complete = true;
    return result;
  });
  const free = rider(t, cart, { coins: 0 });
  await setOff(free, cart);
  h.ticks(free, 4);
  assert.deepEqual(h.at(free), cart.to);
  assert.equal(fades(free).length, 2);

  elite = false;
  const poor = rider(t, cart, { coins: 9 });
  await agree(poor, cart);
  await h.continueLine(poor);
  assert.match(h.shown(poor).text, /^Sorry, but it looks as if you don't have enough money/);
  h.ticks(poor, 6);
  assert.equal(poor.coins(), 9);
  assert.equal(fades(poor).length, 0);
  assert.notDeepEqual(h.at(poor), cart.to);
});
