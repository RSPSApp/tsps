// Run after `yarn build`: node --test tests/death-window-items.test.cjs
//
// A death with Guide prices or a trade open and no room left in the inventory: what is in the window counts with the rest
// of the player's items (kept, a grave, the floor, a retrieval service), and each item ends up in one place. A death that
// loses nothing gives it back. Real plugins, cache, players, trades and deaths.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GODSWORD = 11802; // Armadyl godsword, worth more than anything else here
const SWORD = 1319; // Rune 2h sword
const LOBSTER = 380; // Noted
const COINS = 995;
const WINDOW = [[GODSWORD, 1], [SWORD, 1], [LOBSTER, 3], [COINS, 500]];
const FILLER = [1265, 1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315, 1317];
const ALL = Object.fromEntries([...WINDOW, ...FILLER.map((id) => [id, 1])]);
const FIELD = [3165, 3487, 0];
const WILDERNESS = [3100, 3600, 0];

before(() => h.setup([FIELD, WILDERNESS, [1354, 10259], [2909, 10319], [3222, 3218]]));
after(() => h.teardown());

const sum = (rows) => rows.reduce((out, [id, amount]) => ({ ...out, [id]: (out[id] ?? 0) + amount }), {});
const row = (item) => [item.getId(), item.getAmount()];
const pack = (f) => sum([...f.player.getInventory().getValidItems(), ...f.player.getEquipment().getValidItems()].map(row));
const floor = (f) => sum(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((g) => row(g.getItem())).filter(([id]) => id !== 526));
const lot = (f, attribute) => sum((f.player.getAttribute(attribute)?.items ?? []).filter(Boolean).map((item) => [item.id, item.amount]));
const total = (...places) => sum(places.flatMap((place) => Object.entries(place)));
const waiting = (f) => f.player.getAttribute("inventory:window-items") ?? null;

async function press(f, group, child) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  f.connection.processTurnPackets();
}

const WINDOWS = {
  async "Guide prices"(t, f) {
    f.player.needsPlacement = false;
    await press(f, 387, 3);
    await press(f, 464, 10);
    assert.equal(f.player.__priceCheckerContainer.getValidItems().length, WINDOW.length);
  },
  async "a trade"(t, f) {
    const other = h.actor(t, { at: [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], done: [] });
    if (f.player.getPrivateArea()) f.player.getPrivateArea().enter(other.player);
    other.player.moveTo(f.player.getLocation().clone());
    h.ticks(other, 1);
    const trading = f.player.getTrading();
    for (const own of [trading, other.player.getTrading()]) own.request_delay.finished = own.button_delay.finished = () => true;
    trading.requestTrade(other.player);
    other.player.getTrading().requestTrade(f.player);
    const inventory = f.player.getInventory();
    for (const [id, amount] of WINDOW) trading.handleItem(id, amount, inventory.getSlotForItemId(id), inventory, trading.getContainer());
    assert.equal(trading.getContainer().getValidItems().length, WINDOW.length);
  },
};

/** The window holds WINDOW and the inventory is full of FILLER. */
async function open(t, f, window) {
  const inventory = f.player.getInventory();
  inventory.resetItems();
  for (const [id, amount] of WINDOW) inventory.add(new h.core.Item(id, amount), false);
  await WINDOWS[window](t, f);
  for (const id of FILLER) inventory.add(new h.core.Item(id, 1), false);
  assert.equal(inventory.getFreeSlots(), 0);
}

function die(f, count = 14) {
  f.player.setHitpoints(0);
  h.ticks(f, count);
  assert.equal(f.animations.filter(({ id }) => id === 836).length, 1, "died once");
  assert.equal(f.player.isFinishingDeath(), false);
}

const mode = (value) => (f) => h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode: value });
const skull = (f) => h.core.CombatFactory.skull(f.player, h.core.SkullType.WHITE_SKULL, 500);
const muspah = (f) => { require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah").enter(f.player); h.ticks(f, 5); };
const GRAVE = "gravestones:grave";

const DEATHS = {
  "a death to a monster": { at: FIELD, kept: 3, grave: GRAVE },
  "a skulled death": { at: FIELD, prepare: skull, kept: 0, grave: GRAVE },
  "a death to a player": { at: WILDERNESS, killer: true, kept: 3 },
  "a skulled death to a player": { at: WILDERNESS, prepare: skull, killer: true, kept: 0 },
  "an Ironman's death": { at: FIELD, prepare: mode("ironman"), kept: 3, grave: GRAVE },
  "a Hardcore Ironman's death": { at: FIELD, prepare: mode("hardcore"), kept: 3, grave: GRAVE },
  "an Ultimate Ironman's death": { at: FIELD, prepare: mode("ultimate"), kept: 0 },
  "a death in an instance": { at: [2909, 10319, 0], prepare: muspah, kept: 3, grave: GRAVE },
  "an Ultimate Ironman's death in an instance": { at: [2909, 10319, 0], prepare: (f) => { mode("ultimate")(f); muspah(f); }, kept: 0 },
  "a death to the Alchemical Hydra": {
    at: [1354, 10259, 0], kept: 3, grave: "alchemical-hydra:retrieval",
    prepare: (f) => { require("../plugins/bosses/alchemicalhydra/Lair.AlchemicalHydra").enterLair(f.player); h.ticks(f, 3); },
  },
};

for (const window of Object.keys(WINDOWS)) {
  for (const [name, { at, prepare, killer, kept, grave }] of Object.entries(DEATHS)) {
    if (window === "a trade" && name.includes("Ironman")) continue; // They can't trade.
    test(`${name} with ${window} open`, async (t) => {
      const f = h.actor(t, { at, done: [] });
      const k = h.actor(t, { at, done: [] });
      prepare?.(f);
      await open(t, f, window);
      if (killer) f.player.getCombat().addDamage(k.player, 99);
      const own = f.player.getUsername();
      const before = floor(k);
      die(f);
      assert.deepEqual(before, {});
      const held = grave ? lot(f, grave) : {};
      assert.deepEqual(total(pack(f), floor(f), held, floor(k), pack(k)), ALL, `${own}: every item in one place`);
      assert.equal(waiting(f), null);
      assert.equal(Object.keys(pack(f)).length, kept);
      if (kept > 0) assert.equal(pack(f)[GODSWORD], 1, "the most valuable is kept");
      else assert.equal((grave ? held : killer ? floor(k) : floor(f))[GODSWORD], 1, "lost with the rest");
      if (killer) for (const [id] of WINDOW.slice(1, 3)) assert.equal(floor(f)[id] ?? 0, 0, "nothing lies there as the player's own");
    });
  }

  test(`a death that keeps everything with ${window} open`, async (t) => {
    const f = h.actor(t, { at: FIELD, done: [] });
    await open(t, f, window);
    h.PM.createApi("DeathWindowItemsTest").onShouldDropItemsOnDeath((event) => { if (event.player === f.player) event.shouldDrop = false; });
    die(f);
    assert.deepEqual(total(pack(f), floor(f)), ALL);
    assert.equal(waiting(f), null);
    for (const item of h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())) {
      if (item.getItem().getId() !== 526) assert.ok(item.getPosition().getDistance(f.player.getLocation()) <= 2, "at the respawn");
    }
  });
}

test("a safe death in the Tombs: what has no room waits for some, and a failed raid takes it", async (t) => {
  const Raid = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
  const Retrieval = require("../plugins/minigames/toa/Retrieval.TombsOfAmascut");
  const f = h.actor(t, { at: [3359, 9113, 0], done: [] });
  require("../plugins/minigames/toa/Parties.TombsOfAmascut").createParty(f.player);
  const raid = Raid.begin(f.player);
  raid.enterRoom(f.player, "MAIN_HALL");
  t.after(() => raid.dispose());
  h.ticks(f, 8);
  await open(t, f, "Guide prices");
  die(f);
  assert.deepEqual(pack(f), Object.fromEntries(FILLER.map((id) => [id, 1])));
  assert.deepEqual(sum(waiting(f).map(({ id, amount }) => [id, amount])), Object.fromEntries(WINDOW));
  assert.deepEqual(floor(f), {});
  f.player.getInventory().delete(FILLER[0], 1);
  h.ticks(f, 2);
  assert.equal(waiting(f).length, WINDOW.length - 1, "one came back into the room made");
  raid.fail();
  h.ticks(f, 8);
  const { [FILLER[0]]: _, ...rest } = ALL;
  assert.deepEqual(total(pack(f), lot(f, Retrieval.ATTR_STORED)), rest);
  assert.deepEqual(floor(f), {});
  assert.equal(waiting(f), null);
});

test("a safe death in the Tombs: what waits is outside once the player leaves", async (t) => {
  const Raid = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
  const f = h.actor(t, { at: [3359, 9113, 0], done: [] });
  require("../plugins/minigames/toa/Parties.TombsOfAmascut").createParty(f.player);
  const raid = Raid.begin(f.player);
  raid.enterRoom(f.player, "MAIN_HALL");
  t.after(() => raid.dispose());
  h.ticks(f, 8);
  await open(t, f, "a trade");
  die(f);
  raid.leave(f.player);
  h.ticks(f, 8);
  assert.deepEqual(total(pack(f), floor(f)), ALL);
  assert.equal(waiting(f), null);
  for (const item of h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())) if (item.getItem().getId() !== 526) assert.ok(!item.getPrivateArea());
});

/** Both have an offer in one trade and a full inventory: `a` WINDOW, `b` a whip. */
async function bothOffer(t, at, prepare) {
  const WHIP = 4151;
  const [a, b] = [0, 1].map(() => h.actor(t, { at, done: [] }));
  prepare?.(a);
  const inventory = b.player.getInventory();
  inventory.resetItems();
  a.player.getInventory().resetItems();
  for (const [id, amount] of WINDOW) a.player.getInventory().add(new h.core.Item(id, amount), false);
  inventory.add(new h.core.Item(WHIP, 1), false);
  if (a.player.getPrivateArea()) a.player.getPrivateArea().enter(b.player);
  b.player.moveTo(a.player.getLocation().clone());
  h.ticks(b, 1);
  const trades = [a, b].map((f) => f.player.getTrading());
  for (const own of trades) own.request_delay.finished = own.button_delay.finished = () => true;
  trades[0].requestTrade(b.player);
  trades[1].requestTrade(a.player);
  for (const [f, items] of [[a, WINDOW], [b, [[WHIP, 1]]]]) {
    const own = f.player.getTrading(), carried = f.player.getInventory();
    for (const [id, amount] of items) own.handleItem(id, amount, carried.getSlotForItemId(id), carried, own.getContainer());
    assert.equal(own.getContainer().getValidItems().length, items.length);
    for (const id of FILLER) carried.add(new h.core.Item(id, 1), false);
  }
  return { a, b, theirs: { [WHIP]: 1, ...Object.fromEntries(FILLER.map((id) => [id, 1])) }, WHIP };
}

for (const order of [[0, 1], [1, 0]]) {
  test(`both sides of a trade die in an instance in the same tick, ${order[0] === 0 ? "one" : "the other"} first`, async (t) => {
    const { a, b, theirs } = await bothOffer(t, [2909, 10319, 0], muspah);
    for (const i of order) [a, b][i].player.setHitpoints(0);
    h.ticks(a, 14);
    for (const [f, own] of [[a, ALL], [b, theirs]]) {
      assert.deepEqual(total(pack(f), lot(f, GRAVE)), own);
      assert.deepEqual(floor(f), {});
      assert.equal(waiting(f), null);
    }
  });

  test(`both sides of a trade die skulled to a player in the same tick, ${order[0] === 0 ? "one" : "the other"} first`, async (t) => {
    const { a, b, theirs } = await bothOffer(t, WILDERNESS);
    const k = h.actor(t, { at: WILDERNESS, done: [] });
    for (const f of [a, b]) {
      skull(f);
      f.player.getCombat().addDamage(k.player, 99);
    }
    for (const i of order) [a, b][i].player.setHitpoints(0);
    h.ticks(a, 14);
    assert.deepEqual(floor(k), total(ALL, theirs), "all of it is the killer's");
    for (const f of [a, b]) assert.deepEqual([pack(f), floor(f), waiting(f)], [{}, {}, null]);
  });
}

for (const [name, close, window] of [
  ["the partner declines", (a, b) => b.player.getTrading().closeTrade(), "a trade"],
  ["Guide prices closes", (a) => a.player.getPacketSender().sendInterfaceRemoval(), "Guide prices"],
]) test(`${name} on the tick of the killing blow: the death still counts it`, async (t) => {
  const f = h.actor(t, { at: FIELD, done: [] });
  await open(t, f, window);
  const partner = f.player.getTrading().getInteract();
  f.player.setHitpoints(0);
  close(f, { player: partner });
  h.ticks(f, 14);
  assert.deepEqual(total(pack(f), lot(f, GRAVE)), ALL);
  assert.deepEqual([floor(f), waiting(f)], [{}, null]);
  assert.equal(pack(f)[GODSWORD], 1, "the most valuable is kept");
});

test("a trade partner who lives on in the instance gets their offer back once there is room", async (t) => {
  const { a, b, theirs, WHIP } = await bothOffer(t, [2909, 10319, 0], muspah);
  a.player.setHitpoints(0);
  h.ticks(a, 14);
  assert.deepEqual([pack(b)[WHIP], floor(b), waiting(b)?.length], [undefined, {}, 1]);
  b.player.getInventory().delete(FILLER[0], 1);
  h.ticks(b, 2);
  const { [FILLER[0]]: _, ...rest } = theirs;
  assert.deepEqual([pack(b), floor(b), waiting(b)], [rest, {}, null]);
});
